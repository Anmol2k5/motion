#include "opencl_render.hpp"
#include <cassert>
#include <cstdio>
using namespace statemotion;
int main(){
    constexpr int w=39,h=21;
    Pixel src[w*h],dst[w*h],cpu[w*h];
    for(int i=0;i<w*h;i++)src[i]={double(i%31)/62.,.2,.1,.6};
    auto sample=[](void* data,int x,int y){return static_cast<Pixel*>(data)[y*w+x];};
    FrameRenderInput frame;
    frame.dimensions={w,h,w,h};
    frame.progress.alignment=ids::AlignmentMode::EntireClip;
    frame.progress.visibleDurationSeconds=1;
    frame.progress.visibleElapsedSeconds=.41;
    frame.a.positionNormX=.1;frame.b.positionNormX=.85;
    frame.effectsA.glowEnabled=frame.effectsB.glowEnabled=true;
    frame.effectsA.glowAmount=frame.effectsB.glowAmount=1;
    if(compute::tryRender(frame,src,dst,0,h))return 4;
    compute::shutdown();
    frame.effectsA.glowEnabled=frame.effectsB.glowEnabled=false;
    bool testCpu=std::getenv("STATEMOTION_TEST_POCL")!=nullptr;
    compute::Device device(testCpu);
    if(!device.ready()){
        std::puts("PASS CPU fallback eligibility; SKIP OpenCL parity (no compatible device)");
        return testCpu||std::getenv("STATEMOTION_REQUIRE_GPU")?1:0;
    }
    for(int i=0;i<8;i++){
        if(i==1){frame.sampleCount=7;frame.shutterSeconds=.45;}
        if(i==2){frame.effectsA.cropLeft=.2;frame.effectsB.cornerRadius=.8;frame.effectsB.cropTop=.15;}
        if(i==3){frame.effectsA.strokeEnabled=frame.effectsB.strokeEnabled=true;
          frame.effectsA.strokeColor1={.9,.2,.1,.8};frame.gradientCycleSpeed=.7;}
        if(i==4){frame.effectsA.shadowOpacity=.75;frame.effectsB.shadowSoftness=2;frame.effectsA.shadowDistance=3;}
        if(i==5){frame.effectsA.glowEnabled=frame.effectsB.glowEnabled=true;frame.effectsA.glowRadius=4;frame.effectsB.glowRadius=7;}
        if(i==6){frame.b.rotationRadians=.49;frame.a.scaleX=-.85;frame.progress.curve.overshoot=.35;
                  frame.progress.visibleElapsedSeconds=.81;}
        if(i==7){frame.effectsA.cropLeft=frame.effectsB.cropLeft=1;}
        renderFrame(frame,sample,src,w,h,cpu);
        if(!device.run(framePlans(frame),src,dst,w,h))return 2;
        for(int j=0;j<w*h;j++){
            const auto a=cpu[j],b=dst[j];
            double error=std::abs(a.r-b.r)+std::abs(a.g-b.g)+std::abs(a.b-b.b)+std::abs(a.a-b.a);
            if(!(error<1e-8)){std::printf("FAIL case %d pixel %d error %g\n",i,j,error);return 3;}
        }
    }
    std::puts(testCpu?"OpenCL test device: CPU":"OpenCL test device: GPU");
    std::puts("PASS OpenCL parity: transform, shutter, rounded crop, gradient stroke, shadow, glow, rotated overshoot and transparent output");
}
