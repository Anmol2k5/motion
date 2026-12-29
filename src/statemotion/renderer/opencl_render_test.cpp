#include "opencl_render.hpp"
#if defined(SM_CUDA_HOST_TEST)
#include "cuda_host_test.hpp"
#elif defined(SM_CUDA_TEST)
#include "cuda_render.hpp"
#endif
#include <cassert>
#include <cstdio>
using namespace statemotion;
int main(){
    constexpr int w=39,h=21;
    Pixel src[w*h],dst[w*h],cpu[w*h];
    for(int i=0;i<w*h;i++)src[i]={double(i%31)/62.,.2,.1,.6};
    struct SampleContext{const Pixel* pixels;int width;};
    SampleContext context{src,w};
    auto sample=[](void* data,int x,int y){const auto& c=*static_cast<const SampleContext*>(data);return c.pixels[y*c.width+x];};
    FrameRenderInput frame;
    frame.dimensions={w,h,w,h};
    frame.progress.alignment=ids::AlignmentMode::EntireClip;
    frame.progress.visibleDurationSeconds=1;
    frame.progress.visibleElapsedSeconds=.41;
    frame.a.positionNormX=.1;frame.b.positionNormX=.85;
    frame.effectsA.glowEnabled=frame.effectsB.glowEnabled=true;
    frame.effectsA.glowAmount=frame.effectsB.glowAmount=1;
    if(compute::tryRender(frame,src,dst,0,h))return 4;
    // Host-side routing deliberately skips tiny frames (no ICD startup or
    // out-of-bounds probe) while direct Device tests below use small cases.
    if(compute::tryRender(frame,src,dst,w,h))return 5;
    compute::shutdown();
    frame.effectsA.glowEnabled=frame.effectsB.glowEnabled=false;
#ifdef SM_CUDA_HOST_TEST
    cuda::HostTest device;
    if(!compute::verifyDevicePixels(device))return 21;
#elif defined(SM_CUDA_TEST)
    cuda::Device device;
    if(!device.ready()){std::puts("FAIL CUDA device/driver/PTX unavailable");return 20;}
#else
    bool testCpu=std::getenv("STATEMOTION_TEST_POCL")!=nullptr;
    if(testCpu&&std::getenv("STATEMOTION_REQUIRE_GPU")){
        std::puts("FAIL CPU ICD test cannot satisfy physical GPU requirement");return 10;
    }
    compute::Device device(testCpu);
    if(!device.ready()){
        if(testCpu){std::puts("FAIL required OpenCL CPU ICD unavailable or failed device self-test");return 1;}
        if(std::getenv("STATEMOTION_REQUIRE_GPU")){
            std::puts("FAIL required physical OpenCL GPU unavailable or failed device self-test");return 1;
        }
        std::puts("PASS CPU fallback eligibility; SKIP OpenCL parity (no compatible device)");
        return 0;
    }
#endif
    // Cover the direct identity load and hidden-layer branch, with a
    // translucent hole and a second shutter sample that must be retained.
    for(auto& px:src)px.a=1;
    src[w+1].a=.6;
    RendererTransformState solid;
    auto direct=plan(solid,w,h);
    solid.shadowOpacity=.8;solid.shadowSoftness=5;solid.strokeEnabled=true;solid.strokeWidth=3;
    auto styled=plan(solid,w,h);
    render(styled,sample,&context,w,h,cpu);
    if(!device.run({direct,styled},src,dst,w,h))return 22;
    for(int j=0;j<w*h;++j){
        const auto a=cpu[j],b=dst[j],c=src[j];
        if(!(std::abs(a.r+c.r-2*b.r)+std::abs(a.g+c.g-2*b.g)+
             std::abs(a.b+c.b-2*b.b)+std::abs(a.a+c.a-2*b.a)<1e-8))return 23;
    }
    for(auto& px:src)px.a=.6;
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
        renderFrame(frame,sample,&context,w,h,cpu);
        if(!device.run(framePlans(frame),src,dst,w,h))return 2;
        for(int j=0;j<w*h;j++){
            const auto a=cpu[j],b=dst[j];
            double error=std::abs(a.r-b.r)+std::abs(a.g-b.g)+std::abs(a.b-b.b)+std::abs(a.a-b.a);
            if(!(error<1e-8)){std::printf("FAIL case %d pixel %d error %g\n",i,j,error);return 3;}
        }
    }
    // Same-size buffer reuse must re-upload changed content and plan data.
    // This is an actual-device-only branch, not fake GPU coverage.
    frame.effectsA.cropLeft=frame.effectsB.cropLeft=0;
    frame.effectsA.glowEnabled=frame.effectsB.glowEnabled=false;
    frame.effectsA.strokeEnabled=frame.effectsB.strokeEnabled=false;
    frame.effectsA.shadowOpacity=frame.effectsB.shadowOpacity=0;
    frame.shutterSeconds=0;
    if(!device.run(framePlans(frame),src,dst,w,h)||device.cachedBytes()==0)return 6;
    const auto retained=device.cachedBytes();
    for(auto& px:src)px={.025,.4,.1,.5};
    frame.progress.visibleElapsedSeconds=.21;
    renderFrame(frame,sample,&context,w,h,cpu);
    if(!device.run(framePlans(frame),src,dst,w,h)||device.cachedBytes()!=retained)return 7;
    for(int j=0;j<w*h;++j){
        const auto a=cpu[j],b=dst[j];
        if(!(std::abs(a.r-b.r)+std::abs(a.g-b.g)+std::abs(a.b-b.b)+std::abs(a.a-b.a)<1e-8))return 8;
    }
    if(!device.ready()||device.run(framePlans(frame),src,dst,0,h)||!device.ready())return 9;
    // An oversized inverse coordinate must produce no false source/stroke,
    // even when finite native input overflows the transform multiplication.
    RendererTransformState huge;
    huge.positionX=1e308;huge.positionY=-1e308;huge.scaleX=1e-9;huge.scaleY=-1e-9;
    huge.rotationDeg=53;huge.strokeEnabled=true;huge.strokeWidth=2;
    huge.cropLeft=.1;huge.shadowOpacity=.6;huge.shadowSoftness=1;
    const auto hugePlan=plan(huge,w,h);
    render(hugePlan,sample,&context,w,h,cpu);
    if(!device.run({hugePlan},src,dst,w,h))return 11;
    for(int j=0;j<w*h;++j){
        const auto a=cpu[j],b=dst[j];
        if(!(std::abs(a.r-b.r)+std::abs(a.g-b.g)+std::abs(a.b-b.b)+std::abs(a.a-b.a)<1e-8))return 12;
    }
    // Mixed shutter plans exercise all-pass sequencing when a fully
    // transparent sample retains glow metadata but neither reads nor writes it.
    RendererTransformState glowy;
    glowy.glowEnabled=true;glowy.glowAmount=.45;glowy.glowRadius=3;
    glowy.positionX=2.7;glowy.positionY=1.8;
    auto transparent=glowy;transparent.opacity=0;
    RendererTransformState stroke;
    stroke.strokeEnabled=true;stroke.strokeWidth=.9;stroke.scaleX=.9;
    std::vector<CpuRenderPlan> mixed{plan(glowy,w,h),plan(transparent,w,h),plan(stroke,w,h)};
    Pixel temporary[w*h];
    for(auto& px:cpu)px={};
    for(const auto& p:mixed){
        render(p,sample,&context,w,h,temporary);
        for(int j=0;j<w*h;++j){cpu[j].r+=temporary[j].r;cpu[j].g+=temporary[j].g;cpu[j].b+=temporary[j].b;cpu[j].a+=temporary[j].a;}
    }
    if(!device.run(mixed,src,dst,w,h))return 13;
    for(int j=0;j<w*h;++j){
        const auto a=cpu[j],b=dst[j];
        if(!(std::abs(a.r/3-b.r)+std::abs(a.g/3-b.g)+std::abs(a.b/3-b.b)+std::abs(a.a/3-b.a)<1e-8))return 14;
    }
    // Source and output can differ. An allocation resize must not use old
    // destination extent, and invalid packed parameters never dispatch.
    constexpr int w2=19,h2=17;
    frame.dimensions={w2,h2,w,h};
    renderFrame(frame,sample,&context,w2,h2,cpu);
    if(!device.run(framePlans(frame),src,dst,w2,h2))return 15;
    for(int j=0;j<w2*h2;++j){
        const auto a=cpu[j],b=dst[j];
        if(!(std::abs(a.r-b.r)+std::abs(a.g-b.g)+std::abs(a.b-b.b)+std::abs(a.a-b.a)<1e-8))return 16;
    }
    auto invalid=plan(stroke,w,h);invalid.invScaleX=std::numeric_limits<double>::quiet_NaN();
    dst[0]={.123,.234,.345,.456};
    if(device.run({invalid},src,dst,w,h)||!device.ready()||dst[0].a!=.456)return 17;
#ifdef SM_CUDA_HOST_TEST
    std::puts("PASS CUDA shader math on CPU only");
#elif defined(SM_CUDA_TEST)
    std::puts("PASS CUDA physical device parity");
#else
    std::puts(testCpu?"OpenCL test device: CPU":"OpenCL test device: GPU");
    std::puts("PASS OpenCL parity: transform, shutter, rounded crop, gradient stroke, shadow, glow, rotated overshoot, transparent output, extreme coordinates, mixed FX passes, cache refresh/resize and invalid plans");
#endif
}
