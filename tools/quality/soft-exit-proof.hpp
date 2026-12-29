// Internal CPU evidence. Uses the actual shipped Soft Exit states. Clip End
// and one second are explicit test settings, not changes to the preset.
#pragma once
namespace proof {
constexpr int width=640,height=360,fps=30,end=5*fps;
using Bytes=std::vector<unsigned char>;
struct Art { int time; };
sm::Pixel foreground(void* ptr,int x,int y){
    const int t=static_cast<Art*>(ptr)->time;
    const double u=x/double(width),v=y/double(height);
    const double dx=x-320,dy=y-180;
    const double d=dx*dx+dy*dy;
    if(d<112*112){
        if(dy>4&&int(dy)%12<3)return {.16,.06,.27,1};
        return {1,.8-.46*v,.24+.12*v,1};
    }
    if(d>129*129&&d<130*130)return {.82,.4,.67,1};
    if((x+2*t)%94==0&&(y+2*x)%47==0)return {.92,.68,1,1};
    if(y>235+int(24*std::sin(3.14*4*u+t*.02))){
        const int step=(x+t)%64;
        return {step<2?.31:.16,.065,.27+.15*v,1};
    }
    return {.23+.42*v,.055+.11*v,.36+.27*u,1};
}
sm::Pixel backing(int x,int y,int t){
    const double u=x/double(width),v=y/double(height);
    const bool stripe=((x+y-t*2+width)%112)<5;
    return {.025+.12*u,.48+.34*u+.09*stripe,.52+.4*v,1};
}
void append(Bytes& bytes,sm::Pixel p){
    for(double c:{p.r,p.g,p.b})bytes.push_back(static_cast<unsigned char>(std::lround(255*std::clamp(c,0.,1.))));
}
}
inline void softExitProof(const std::vector<Scenario>& scenarios){
    using namespace proof;
    const auto it=std::find_if(scenarios.begin(),scenarios.end(),[](auto& s){return s.id=="bundled-soft-exit";});
    if(it==scenarios.end())throw std::runtime_error("Soft Exit is missing");
    auto input=it->input;
    input.dimensions={width,height,width,height};
    const auto timing=input.progress;
    std::vector<sm::Pixel> output(width*height);
    std::ofstream video("composite.rgb",std::ios::binary),source("foreground.rgb",std::ios::binary),
                  back("backing.rgb",std::ios::binary),alpha("alpha.csv");
    alpha<<"frame,seconds,linear,eased,centerAlpha,maxAlpha\n";
    alpha.precision(17);
    double previous=1;
    // 0..149 form the 5s clip. 150 is the mathematical endpoint, retained
    // separately because an exclusive five-second export has no frame 150.
    for(int t=0;t<=end;++t){
        Art frame{t};
        input.progress=sm::host::buildProgressInput(t,end,fps,timing.mode,sm::ids::AlignmentMode::ClipEnd,
            1.,0.,0.,timing.easing,timing.curve);
        const auto q=sm::evaluateProgress(input.progress);
        require(q.ok&&std::abs(q.result.linearProgress-std::max(0.,(t-4*fps)/double(fps)))<1e-12,*it,"exit timing");
        sm::renderFrame(input,foreground,&frame,width,height,output.data());
        const double center=output[(height/2)*width+width/2].a;
        require(std::abs(center-(1-q.result.easedProgress))<1e-9,*it,"wrong center opacity");
        if(t<=4*fps)require(center==1,*it,"early fade");
        else require(center<previous,*it,"exit opacity not decreasing");
        previous=center;
        Bytes a,b,c;
        for(auto* bytes:{&a,&b,&c})bytes->reserve(width*height*3);
        double peak=0;
        for(int y=0;y<height;y++)for(int x=0;x<width;x++){
            const auto src=foreground(&frame,x,y),bg=backing(x,y,t),p=output[y*width+x];
            if(t<=4*fps)require(close(p,src,1e-9),*it,"changed before clip end window");
            if(t==end)require(close(p,{0,0,0,0},0),*it,"nontransparent endpoint");
            peak=std::max(peak,p.a);
            append(a,src);append(b,bg);
            append(c,{p.r+bg.r*(1-p.a),p.g+bg.g*(1-p.a),p.b+bg.b*(1-p.a),1});
        }
        alpha<<t<<','<<t/double(fps)<<','<<q.result.linearProgress<<','<<q.result.easedProgress<<','<<center<<','<<peak<<'\n';
        source.write(reinterpret_cast<const char*>(a.data()),a.size());
        back.write(reinterpret_cast<const char*>(b.data()),b.size());
        video.write(reinterpret_cast<const char*>(c.data()),c.size());
    }
    if(!source||!back||!video||!alpha)throw std::runtime_error("Failed to write Soft Exit frames");
}
