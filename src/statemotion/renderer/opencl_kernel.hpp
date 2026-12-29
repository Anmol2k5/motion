#pragma once
namespace statemotion::compute {
// Scalar parameters are packed on the host; no compiler-dependent C++ struct
// layouts cross the OpenCL boundary. Source and destination are premultiplied.
inline constexpr const char* source=R"CLC(
#pragma OPENCL EXTENSION cl_khr_fp64 : enable
inline double4 at(__global const double4* pixels,int w,int h,int x,int y){
    if(x<0||y<0||x>=w||y>=h)return (double4)(0.0);
    return pixels[(size_t)y*w+x];
}
// Plan offsets: inverse transform 0..8, mask 9..15, stroke 16..28,
// shadow 29..32 and glow 33..34.
inline double4 content(__global const double4* src,int sw,int sh,__global const double* p,
                       double x,double y,double3* geometry){
        double dx=x-p[6],dy=y-p[7];
        double sx=(p[2]*dx+p[3]*dy)*p[0]+p[4];
        double sy=(-p[3]*dx+p[2]*dy)*p[1]+p[5];
        if(p[15]!=0.0){sx=x;sy=y;}
        // A huge but finite transform can overflow the inverse pixel mapping.
        // Never floor-cast nonfinite values or accidentally draw a stroke when
        // OpenCL fmax/clamp discards NaN. Match the software zero contribution.
        if(!isfinite(sx)||!isfinite(sy)){
            *geometry=(double3)(0.0,0.0,INFINITY);
            return (double4)(0.0);
        }
        double4 pixel=(double4)(0.0);
        if(p[15]!=0.0){
            *geometry=(double3)(sx,sy,0.0);
            return at(src,sw,sh,(int)x,(int)y)*p[8];
        }
        if(sx>-1&&sy>-1&&sx<sw&&sy<sh){
            int u=(int)floor(sx),v=(int)floor(sy);
            double4 a=mix(at(src,sw,sh,u,v),at(src,sw,sh,u+1,v),sx-u);
            double4 b=mix(at(src,sw,sh,u,v+1),at(src,sw,sh,u+1,v+1),sx-u);
            pixel=mix(a,b,sy-v);
        }
        if(p[14]==0.0&&p[16]==0.0){
            *geometry=(double3)(sx,sy,0.0);
            return pixel*p[8];
        }
        double px=fabs(sx-p[9])-p[11],py=fabs(sy-p[10])-p[12];
        double distance=hypot(fmax(px,0.0),fmax(py,0.0))+fmin(fmax(px,py),0.0)-p[13];
        pixel*=p[8]*(p[14]!=0.0?clamp(0.5-distance,0.0,1.0):1.0);
        *geometry=(double3)(sx,sy,distance);
        return pixel;
}

// Passes 1 and 2 are separable sliding windows for a single shutter sample.
// Each row/column runs independently. Zero padding matches the CPU filter.
__kernel void composite(__global const double4* src,__global double4* dst,
                      __global const double* plans,int count,int sw,int sh,int stride,
                      __global double* horizontal,__global double* glow,
                      int w,int h,int first,int last,int pass){
    int x=get_global_id(0),y=get_global_id(1);
    __global const double* plan=plans+first*stride;
    double3 geo;
    if(pass==1){
        int r=(int)plan[34];
        double sum=0;
        for(int i=0;i<=min(r,w-1);i++)sum+=content(src,sw,sh,plan,i,y,&geo).w;
        for(int i=0;i<w;i++){
            horizontal[y*w+i]=sum/(2*r+1);
            if(i>=r)sum-=content(src,sw,sh,plan,i-r,y,&geo).w;
            if(i+r+1<w)sum+=content(src,sw,sh,plan,i+r+1,y,&geo).w;
        }
        return;
    }
    if(pass==2){
        int r=(int)plan[34];
        double sum=0;
        for(int i=0;i<=min(r,h-1);i++)sum+=horizontal[i*w+x];
        for(int i=0;i<h;i++){
            glow[i*w+x]=fmax(0.0,sum/(2*r+1));
            if(i>=r)sum-=horizontal[(i-r)*w+x];
            if(i+r+1<h)sum+=horizontal[(i+r+1)*w+x];
        }
        return;
    }
    size_t index=(size_t)y*w+x;
    double4 total=first==0?(double4)(0.0):dst[index];
    for(int i=first;i<last;i++){
        __global const double* p=plans+i*stride;
        if(p[8]<=0.0)continue;
        double4 pixel=content(src,sw,sh,p,x,y,&geo);
        if(pixel.w==1.0){total+=pixel;continue;}
        double sx=geo.x,sy=geo.y,distance=geo.z;
        double4 background=(double4)(0.0);
        if(p[29]>0.0){
            int r=(int)p[32];
            double sum=0;
            for(int j=-r;j<=r;j++)for(int k=-r;k<=r;k++)
                sum+=content(src,sw,sh,p,x-p[30]+k,y-p[31]+j,&geo).w;
            background.w=clamp(sum/((2*r+1)*(2*r+1))*p[29],0.0,1.0);
        }
        if(p[33]>0.0){
            double a=clamp(glow[index]*p[33],0.0,1.0);
            background=(double4)(a)+background*(1.0-a);
        }
        if(p[16]>0.0&&isfinite(distance)){
            double coverage=clamp(p[16]+0.5-fabs(distance),0.0,1.0);
            if(coverage>0.0){
            double t=clamp(0.5+((sx-p[9])*p[17]+(sy-p[10])*p[18])/p[19],0.0,1.0);
            if(p[20]!=0.0){t+=p[20];t-=floor(t);}
            double4 color=clamp(mix(vload4(0,p+21),vload4(0,p+25),t),0.0,1.0);
            double alpha=color.w*coverage*p[8];
            background=(double4)(color.xyz*alpha,alpha)+background*(1.0-alpha);
            }
        }
        total+=pixel+background*(1.0-pixel.w);
    }
    dst[index]=last==count?total/(double)count:total;
}
)CLC";
}
