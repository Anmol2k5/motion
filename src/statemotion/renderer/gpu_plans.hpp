#pragma once
#include "frame_render.hpp"
#include <array>
#include <algorithm>
#include <cmath>

namespace statemotion::compute {
// Both GPU kernels use this flat double array as their wire format.
struct PackedPlans {
    static constexpr int stride=35;
    int sw{},sh{},count{};
    bool needsGlow{};
    std::array<std::array<double,stride>,64> data;
    bool pack(const std::vector<CpuRenderPlan>& plans,int w,int h) {
        if(plans.empty()||plans.size()>data.size())return false;
        sw=plans.front().srcW;sh=plans.front().srcH;count=static_cast<int>(plans.size());
        needsGlow=false;
        if(sw<=0||sh<=0)return false;
        for(int i=0;i<count;i++){
            const auto& p=plans[i];
            if(p.srcW!=sw||p.srcH!=sh)return false;
            const auto& a=p.strokeColor1;
            const auto& b=p.strokeColor2;
            const double extent=std::max(1.0,std::abs(p.strokeGradientDx)*(p.cropMaxX-p.cropMinX)+
                                             std::abs(p.strokeGradientDy)*(p.cropMaxY-p.cropMinY));
            data[i]={p.invScaleX,p.invScaleY,p.cosR,p.sinR,p.anchorX,p.anchorY,p.translateX,p.translateY,
                     p.fullyTransparent?0.0:p.opacity,p.cropCenterX,p.cropCenterY,p.cropHalfInnerW,p.cropHalfInnerH,
                     p.cornerRadiusPx,double(p.hasCropMask),double(p.identityTransform),p.hasStroke?p.strokeWidthPx:0.0,
                     p.strokeGradientDx,p.strokeGradientDy,extent,p.strokeGradientPhaseOffset,
                     a.r,a.g,a.b,a.a,b.r,b.g,b.b,b.a,
                     p.hasShadow?p.shadowOpacity:0.0,p.shadowOffsetX,p.shadowOffsetY,
                     std::clamp(std::ceil(p.shadowSoftnessPx),0.0,5.0),p.hasGlow?p.glowAmount:0.0,
                     std::clamp(std::ceil(p.glowRadiusPx),0.0,double(std::max(w,h)))};
            for(const double value:data[i])if(!std::isfinite(value))return false;
            needsGlow=needsGlow||(p.hasGlow&&!p.fullyTransparent);
        }
        return true;
    }
};
template<class Backend> bool verifyDevicePixels(Backend& backend) noexcept {
        try{
            constexpr int w=17,h=13;
            std::array<Pixel,w*h> sourcePixels{},expected{},actual{};
            for(int y=0;y<h;++y)for(int x=0;x<w;++x){
                const auto a=double((x*11+y*17)%37)/36;
                sourcePixels[y*w+x]={a*.71,a*double(x)/w,a*.26,a};
            }
            struct SampleContext { const Pixel* pixels; int width; };
            SampleContext sampleContext{sourcePixels.data(),w};
            auto sample=[](void* src,int x,int y)->Pixel{
                const auto* c=static_cast<const SampleContext*>(src);
                return c->pixels[static_cast<std::size_t>(y)*c->width+x];
            };
            FrameRenderInput f;
            f.dimensions={w,h,w,h};
            f.progress.alignment=ids::AlignmentMode::EntireClip;
            f.progress.visibleDurationSeconds=1;
            f.progress.visibleElapsedSeconds=.43;
            f.a.positionNormX=.43;f.a.positionNormY=.51;
            f.b.positionNormX=.71;f.b.positionNormY=.31;
            f.a.scaleX=.81;f.b.scaleY=.92;f.b.rotationRadians=.19;f.b.opacity=.8;
            f.effectsA.cropLeft=.07;f.effectsB.cornerRadius=.2;
            f.effectsA.strokeEnabled=f.effectsB.strokeEnabled=true;
            f.effectsA.strokeWidth=f.effectsB.strokeWidth=1.1;
            f.effectsA.strokeColor1={.91,.2,.15,.7};f.effectsB.strokeColor2={.3,.51,.93,.4};
            f.effectsA.shadowOpacity=f.effectsB.shadowOpacity=.4;
            f.effectsA.shadowSoftness=f.effectsB.shadowSoftness=1;
            f.effectsA.shadowDistance=f.effectsB.shadowDistance=2;
            f.effectsA.glowEnabled=f.effectsB.glowEnabled=true;
            f.effectsA.glowAmount=f.effectsB.glowAmount=.6;
            f.effectsA.glowRadius=f.effectsB.glowRadius=2;
            f.gradientCycleSpeed=.09;f.shutterSeconds=.21;f.sampleCount=3;
            renderFrame(f,sample,&sampleContext,w,h,expected.data());
            if(!backend.run(framePlans(f),sourcePixels.data(),actual.data(),w,h))return false;
            for(std::size_t i=0;i<expected.size();++i){
                const auto a=expected[i],b=actual[i];
                const double error=std::abs(a.r-b.r)+std::abs(a.g-b.g)+std::abs(a.b-b.b)+std::abs(a.a-b.a);
                if(!(error<1e-8))return false;
            }
            return true;
        }catch(...){return false;}
    }
}
