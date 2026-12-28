// CPU-only execution of the translated kernel. This validates the math and
// launch bounds independently of driver availability, not hardware behavior.
#pragma once
#include "composite.cuh"
#include "gpu_plans.hpp"
#include "opencl_buffer_cache.hpp"
namespace statemotion::cuda {
struct HostTest {
    size_t bytes{};
    bool ready()const{return true;}
    size_t cachedBytes()const{return bytes;}
    bool run(const std::vector<CpuRenderPlan>& plans,const Pixel* input,Pixel* output,int w,int h){
        compute::PackedPlans p;
        compute::BufferSizes sizes{};
        if(!p.pack(plans,w,h)||!compute::bufferSizes(p.sw,p.sh,w,h,p.count*sizeof(p.data[0]),
            p.needsGlow,sizeof(Pixel),sizes))return false;
        bytes=0;for(auto size:sizes)bytes+=size;
        std::vector<V4> src(p.sw*p.sh),dst(w*h);
        for(int i=0;i<p.sw*p.sh;i++)src[i]={input[i].r,input[i].g,input[i].b,input[i].a};
        std::vector<double> horizontal(sizes[3]/sizeof(double)),glow(sizes[4]/sizeof(double));
        for(int first=0;first<p.count;){
            int last=p.needsGlow?first+1:p.count;
            auto stage=[&](int pass){
                for(SM_Y=0;SM_Y<(pass==2?1:(h+7)/8*8);SM_Y++)
                    for(SM_X=0;SM_X<(pass==1?1:(w+15)/16*16);SM_X++)
                        composite(src.data(),dst.data(),p.data.front().data(),p.count,p.sw,p.sh,p.stride,
                                  horizontal.data(),glow.data(),w,h,first,last,pass);
            };
            if(p.data[first][8]>0&&p.data[first][33]>0){stage(1);stage(2);}
            stage(0);
            first=last;
        }
        for(int i=0;i<w*h;i++)output[i]={dst[i].x,dst[i].y,dst[i].z,dst[i].w};
        return true;
    }
};
}
