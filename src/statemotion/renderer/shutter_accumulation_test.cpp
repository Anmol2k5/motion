#include "frame_render.hpp"
#include <cstdio>
#include <cstdlib>
#include <vector>
using namespace statemotion;
namespace {
constexpr int W=57,H=43,SW=39,SH=31;
Pixel sample(void*,int x,int y){
    if(x<0||y<0||x>=SW||y>=SH)std::abort();
    const auto a=double((x*13+y*7)%31)/30;
    return {a*x/SW,a*y/SH,.27*a,a};
}
void require(bool pass,const char* label){if(!pass){std::fprintf(stderr,"FAIL %s\n",label);std::exit(1);}}
void compare(const FrameRenderInput& frame){
    const auto plans=framePlans(frame);
    std::vector<Pixel> expected(W*H),temporary(W*H),actual(W*H);
    // Explicit full-image sample sums: the previous production algorithm.
    require(!plans.empty(),"valid shutter plan");
    for(size_t k=0;k<plans.size();++k){
        render(plans[k],sample,nullptr,W,H,temporary.data());
        for(size_t i=0;i<expected.size();++i){
            if(k==0)expected[i]=temporary[i];
            else {expected[i].r+=temporary[i].r;expected[i].g+=temporary[i].g;expected[i].b+=temporary[i].b;expected[i].a+=temporary[i].a;}
        }
    }
    for(auto& p:expected){p.r/=plans.size();p.g/=plans.size();p.b/=plans.size();p.a/=plans.size();}
    for(const auto options:{cpu::RenderOptions{},cpu::RenderOptions{true,4,1}}){
        renderFrame(frame,sample,nullptr,W,H,actual.data(),options);
        for(size_t i=0;i<actual.size();++i){
            const auto a=actual[i],b=expected[i];
            require(a.r==b.r&&a.g==b.g&&a.b==b.b&&a.a==b.a,"exact full-image sum parity");
            require(std::isfinite(a.a),"finite output");
        }
    }
}
}
int main(){
    FrameRenderInput f;f.dimensions={W,H,SW,SH};
    f.progress.alignment=ids::AlignmentMode::EntireClip;f.progress.visibleDurationSeconds=1;
    f.progress.visibleElapsedSeconds=.5;f.progress.easing=EasingMode::LINEAR;
    f.a.positionNormX=.2;f.b.positionNormX=.7;f.a.scaleX=-.8;f.b.scaleY=.7;f.b.rotationRadians=.35;
    f.sampleCount=9;f.shutterSeconds=.9;
    compare(f);
    f.effectsA.cropLeft=.1;f.effectsB.cornerRadius=.35;
    f.effectsA.shadowOpacity=.6;f.effectsB.shadowOpacity=.8;
    f.effectsA.shadowDistance=2.7;f.effectsB.shadowSoftness=1.4;
    compare(f);
    f.effectsA.strokeEnabled=f.effectsB.strokeEnabled=true;f.effectsA.strokeWidth=1.2;f.effectsB.strokeWidth=2.7;
    f.effectsA.strokeColor1={.51,.12,.34,.7};f.effectsB.strokeColor2={.2,.72,.3,.6};f.gradientCycleSpeed=.4;
    compare(f);
    f.effectsB.glowEnabled=true;f.effectsB.glowAmount=1;f.effectsB.glowRadius=3.5;
    compare(f); // spans ordinary and neighborhood-filtered samples
    f.effectsA.glowEnabled=true;f.effectsA.glowAmount=.6;compare(f);
    f.a.opacity=f.b.opacity=0;
    compare(f); // transparent plans must not erase earlier contributions
    const auto p=plan(f.effectsA,SW,SH);
    std::vector<Pixel> pixels(W*H,{.2,.3,.4,.5});
    require(!renderRows(p,sample,nullptr,W,H,0,H,pixels.data(),true),"glow cannot overwrite accumulation buffer");
    require(pixels.front().a==.5&&pixels.back().a==.5,"failed accumulation left output untouched");
    std::puts("PASS exact shutter accumulation: serial/threaded transform, crop, shadow, stroke, mixed/full glow, transparent and rejected unsafe in-place glow");
}
