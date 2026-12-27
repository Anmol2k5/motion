#ifndef STATEMOTION_FRAME_RENDER_HPP
#define STATEMOTION_FRAME_RENDER_HPP
#include "progress_engine.h"
#include "statemotion_render_input.hpp"
#include "parallel_render.hpp"
#include <vector>
#include <array>
namespace statemotion {
struct FrameRenderInput {
 TransformState a,b;
 RendererTransformState effectsA,effectsB;
 ProgressInput progress;
 raster::RenderDimensions dimensions;
 double shutterSeconds=0;
 int sampleCount=1;
 double gradientCycleSpeed=0;
 // Optional host-checked values for the one keyframeable native parameter.
 // Both CPU and standalone OpenCL use this same immutable shutter snapshot.
 std::array<double,64> manualShutterProgress{};
 int manualShutterCount=0;
};
inline int frameSampleCount(int requested,double shutterSeconds) noexcept {
 return std::isfinite(shutterSeconds)&&shutterSeconds>0&&requested>1
        ?std::clamp(requested,2,64):1;
}
inline double frameSampleOffset(int index,int count,double shutterSeconds) noexcept {
 return count<=1?0:(static_cast<double>(index)/(count-1)-.5)*shutterSeconds;
}
// CPU and OpenCL consume the same per-shutter geometry and timing.
inline std::vector<CpuRenderPlan> framePlans(const FrameRenderInput& input) {
 std::vector<CpuRenderPlan> plans;
 const int samples=frameSampleCount(input.sampleCount,input.shutterSeconds);
 for(int i=0;i<samples;++i){
   auto progress=input.progress;
   const double offset=frameSampleOffset(i,samples,input.shutterSeconds);
   progress.visibleElapsedSeconds+=offset;
   if(progress.mode==ids::ProgressMode::Manual && input.manualShutterCount==samples)
     progress.manualProgress=input.manualShutterProgress[i];
   auto evaluated=evaluateProgress(progress);
   if(!evaluated.ok)continue;
   const double t=evaluated.result.easedProgress;
   auto canonical=interpolateCanonical(input.a,input.b,t);
   auto geometry=raster::toRendererTransformState(canonical,input.dimensions);
   auto state=interpolate(input.effectsA,input.effectsB,t);
   state.positionX=geometry.positionX;state.positionY=geometry.positionY;
   state.scaleX=geometry.scaleX;state.scaleY=geometry.scaleY;state.rotationDeg=geometry.rotationDeg;
   state.anchorX=geometry.anchorX;state.anchorY=geometry.anchorY;state.opacity=geometry.opacity;
   state.strokeGradientPhaseOffset=progress.visibleElapsedSeconds*input.gradientCycleSpeed;
   plans.push_back(plan(state,input.dimensions.sourceW,input.dimensions.sourceH));
 }
 return plans;
}
// Samples the transform/FX trajectory against the supplied source frame.
// Source-time resampling belongs to the Adobe host and is not implied here.
inline void renderFrame(const FrameRenderInput& input,Sampler sampler,void* user,
                        int width,int height,Pixel* output,
                        const cpu::RenderOptions& options = {}) {
 if(width<=0||height<=0||!output)return;
 if(width>std::numeric_limits<int>::max()/height)
   throw std::length_error("StateMotion CPU pixel count too large");
 const size_t count=static_cast<size_t>(width)*height;
 const auto plans=framePlans(input);
 const auto valid=plans.size();
 if(!valid){std::fill(output,output+count,Pixel{});return;}
 // Single-sample frames used to allocate and zero an extra full Pixel image.
 // Write directly to the caller's destination, also seeding the sum for
 // shutter sampling. This saves 63.3 MiB at HD / 253 MiB at 4K / 1012.5 MiB
 // at UHD 8K when motion blur isn't sampling multiple plans.
 cpu::renderParallel(plans.front(),sampler,user,width,height,output,count,options);
 if(valid==1)return;
 // Allocate a second full-frame image only when a later shutter sample
 // actually requires a neighborhood glow filter. Ordinary transform, crop,
 // stroke and shadow samples accumulate directly into the existing sum.
 std::vector<Pixel> temporary;
 for(size_t sample=1;sample<valid;++sample){
   if(!plans[sample].hasGlow || plans[sample].fullyTransparent){
     cpu::renderParallel(plans[sample],sampler,user,width,height,output,count,options,true);
     continue;
   }
   if(temporary.empty())temporary.resize(count);
   cpu::renderParallel(plans[sample],sampler,user,width,height,temporary.data(),count,options);
   for(size_t p=0;p<count;++p){output[p].r+=temporary[p].r;output[p].g+=temporary[p].g;output[p].b+=temporary[p].b;output[p].a+=temporary[p].a;}
 }
 for(size_t p=0;p<count;++p){output[p].r/=valid;output[p].g/=valid;output[p].b/=valid;output[p].a/=valid;}
}
}
#endif
