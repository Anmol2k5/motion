// SDK-free actual production render regression; discovered by verify-development.
// Pixel assertions use original analytical patterns, not screenshots of another
// product. Host-specific frame acquisition, pixel layouts and exports are tested separately.
#include "frame_render.hpp"
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <limits>
#include <vector>

namespace sm = statemotion;
namespace {
int failed=0;
struct Source {int w,h; int calls=0; bool outOfBounds=false;};
constexpr sm::Pixel sentinel{-2,-3,-4,-5};
void check(bool ok,const char* issue){if(!ok){std::fprintf(stderr,"FAIL: %s\n",issue);++failed;}}
bool close(sm::Pixel a,sm::Pixel b,double tolerance=1e-10){
 return std::abs(a.r-b.r)<=tolerance&&std::abs(a.g-b.g)<=tolerance&&std::abs(a.b-b.b)<=tolerance&&std::abs(a.a-b.a)<=tolerance;
}
bool valid(sm::Pixel p) {
 return std::isfinite(p.a)&&std::isfinite(p.r)&&std::isfinite(p.g)&&std::isfinite(p.b)&&p.a>=0&&p.a<=1+1e-12&&
        p.r>=0&&p.g>=0&&p.b>=0&&p.r<=p.a+1e-12&&p.g<=p.a+1e-12&&p.b<=p.a+1e-12;
}
sm::Pixel source(void* user,int x,int y) {
 auto& src=*static_cast<Source*>(user); ++src.calls;
 if(x<0||y<0||x>=src.w||y>=src.h){src.outOfBounds=true;return {};}
 const double alpha=((x+2*y)%3==0)?0.4:0.8;
 return {alpha*x/src.w,alpha*y/src.h,alpha*.75,alpha};
}
sm::Pixel solid(void* user,int x,int y) {
 auto& src=*static_cast<Source*>(user); ++src.calls;
 if(x<0||y<0||x>=src.w||y>=src.h){src.outOfBounds=true;return {};}
 return {.4,.2,.6,.8};
}
sm::Pixel impulse(void*,int x,int y){return x==0&&y==0?sm::Pixel{.4,.2,.6,.8}:sm::Pixel{};}
bool transparent(const std::vector<sm::Pixel>& out){return std::all_of(out.begin(),out.end(),[](sm::Pixel p){return close(p,{},0);});}
bool exactImage(const std::vector<sm::Pixel>& a,const std::vector<sm::Pixel>& b){
 if(a.size()!=b.size())return false;
 for(size_t i=0;i<a.size();++i)if(!close(a[i],b[i],0))return false;
 return true;
}
void verifyRows(const sm::RendererTransformState& state,int outW,int outH,int srcW,int srcH) {
 Source src{srcW,srcH};
 auto p=sm::plan(state,srcW,srcH);
 std::vector<sm::Pixel> whole(static_cast<size_t>(outW)*outH),tiled(whole.size(),sentinel);
 sm::render(p,source,&src,outW,outH,whole.data());
 // Render rows out of order; every write must stay in the owned region.
 auto cut=outH/2;
 check(sm::renderRows(p,source,&src,outW,outH,cut,outH-cut,tiled.data()),"valid bottom rows");
 for(size_t i=0;i<tiled.size();++i)
   check(close(tiled[i],i<static_cast<size_t>(cut)*outW?sentinel:whole[i],0),"bottom writes outside owned row or changes pixels");
 check(sm::renderRows(p,source,&src,outW,outH,0,cut,tiled.data()),"valid top rows");
 check(exactImage(whole,tiled),"tiled render differs bitwise from whole render");
 check(!src.outOfBounds,"row sampler access outside source");
 check(std::all_of(whole.begin(),whole.end(),valid),"row render invalid premultiplied color");
}
}
int main() {
 constexpr int W=13,H=9;
 Source src{W,H};
 std::vector<sm::Pixel> out(W*H), sentinelFrame(out.size(),sentinel);

 // A negative fractional coordinate must sample the valid zero-padded fringe
 // rather than clamp to the source edge or truncate toward zero.
 sm::RendererTransformState t;t.positionX=.25;
 sm::render(sm::plan(t,W,H),solid,&src,W,H,out.data());
 check(close(out[0],{.3,.15,.45,.6}),"fractional transparent left fringe");
 check(close(out[1],{.4,.2,.6,.8}),"interior identity color after fractional shift");
 t.positionX=0;t.positionY=.25;
 sm::render(sm::plan(t,W,H),solid,&src,W,H,out.data());
 check(close(out[0],{.3,.15,.45,.6}),"fractional transparent top fringe");

 // Exact negative-scale reflection on a patterned translucent source.
 t={};t.positionX=W-1;t.scaleX=-1;
 sm::render(sm::plan(t,W,H),source,&src,W,H,out.data());
 for(int y=0;y<H;++y)for(int x=0;x<W;++x)
   check(close(out[static_cast<size_t>(y)*W+x],source(&src,W-1-x,y)),"negative scale mirror");

 // Very large finite point/scale combinations remain transparent, not UB.
 // Both content and the shadow-alpha sampling branch used to cast floor(sx)
 // to int *before* testing bounds.
 for(double offset:{1e15,-1e15,1e308,-1e308}){
  t={};t.positionX=offset;t.positionY=-offset;t.scaleX=.00000001;t.scaleY=-.00000001;
  t.rotationDeg=33;t.cropLeft=.2;t.cornerRadius=.7;t.shadowOpacity=.8;t.shadowDistance=5;
  for(int effects=0;effects<2;++effects){
   t.strokeEnabled=effects==1;t.glowEnabled=effects==1;t.glowAmount=.5;
   sm::render(sm::plan(t,W,H),source,&src,W,H,out.data());
   check(transparent(out),"extreme transformed content, mask, shadow, stroke/glow must remain transparent");
  }
 }
 // Opposite-sign extreme positions are allowed by canonical point format.
 // Interpolating between them must produce the correct finite middle, not
 // overflow b-a; the exact A/B states must never become NaN/Infinity.
 sm::TransformState a,b;
 a.positionNormX=1.5e308;b.positionNormX=-1.5e308;
 const auto ca=sm::interpolateCanonical(a,b,0),cb=sm::interpolateCanonical(a,b,1),
            cm=sm::interpolateCanonical(a,b,.5);
 check(ca.positionNormX==a.positionNormX&&cb.positionNormX==b.positionNormX&&cm.positionNormX==0,
       "canonical extreme interpolation exact endpoints and finite midpoint");
 sm::RendererTransformState ra,rb;
 ra.positionX=1.5e308;rb.positionX=-1.5e308;
 const auto rm=sm::interpolate(ra,rb,.5);
 check(rm.positionX==0&&sm::interpolate(ra,rb,1).positionX==rb.positionX,
       "renderer extreme scalar interpolation finite");
 sm::render(sm::plan(rm,W,H),solid,&src,W,H,out.data());
 check(close(out[0],{.4,.2,.6,.8}),"opposite-sign middle returns visible frame");

 // A huge but finite shadow radius must be clamped before int conversion,
 // preserving the existing bounded radius 5 software filter behavior.
 t={};t.shadowOpacity=.6;t.shadowDistance=4;t.shadowSoftness=1e100;
 sm::render(sm::plan(t,W,H),source,&src,W,H,out.data());
 auto softened=out;t.shadowSoftness=5;
 sm::render(sm::plan(t,W,H),source,&src,W,H,out.data());
 check(exactImage(softened,out),"shadow radius clamps before integer conversion");

 // Non-finite host state is fail-transparent before coordinate conversion;
 // invalid color/FX values should not leak NaNs into host pixel buffers.
 for(auto bad:{std::numeric_limits<double>::quiet_NaN(),std::numeric_limits<double>::infinity()}){
  for(int field=0;field<6;++field){
   t={};switch(field){
    case 0:t.positionX=bad;break;
    case 1:t.scaleY=bad;break;
    case 2:t.rotationDeg=bad;break;
    case 3:t.opacity=bad;break;
    case 4:t.strokeEnabled=true;t.strokeColor1.r=bad;break;
    case 5:t.glowEnabled=true;t.glowAmount=bad;break;
   }
   const auto calls=src.calls;
   sm::render(sm::plan(t,W,H),source,&src,W,H,out.data());
   check(transparent(out)&&src.calls==calls,"corrupt state must not sample or write NaN");
  }
 }
 check(!src.outOfBounds,"extreme-coordinate sampling touched no out-of-range source pixels");

 // Exact global row coordinates with no numerical reparameterization,
 // including near-singular scaling, nested source dimensions, masks, shadows,
 // stroke gradients and overlapping effects. Test destination sentinels.
 t={};verifyRows(t,23,11,23,11);
 t.positionX=9.123;t.positionY=3.771;t.anchorX=2.27;t.anchorY=1.3;
 t.scaleX=.000001;t.scaleY=-.000002;t.rotationDeg=54.321;
 verifyRows(t,23,11,13,9);
 t.scaleX=.7;t.scaleY=1.2;t.cropLeft=.13;t.cornerRadius=.6;
 t.shadowOpacity=.8;t.shadowSoftness=3.7;t.shadowAngleDeg=45;
 verifyRows(t,23,11,13,9);
 t.strokeEnabled=true;t.strokeWidth=2;t.strokeColor1={1,0,0,.5};t.strokeColor2={0,0,1,1};
 t.strokeGradientAngleDeg=17.5;t.strokeGradientPhaseOffset=.2;
 verifyRows(t,23,11,13,9);
 t.opacity=0;verifyRows(t,23,11,13,9);

 // Guard output on rejected row requests, including a partial glow stripe.
 t={};auto p=sm::plan(t,W,H);out=sentinelFrame;
 check(!sm::renderRows(p,source,&src,W,H,-1,2,out.data())&&exactImage(sentinelFrame,out),"negative row rejected without writes");
 check(!sm::renderRows(p,source,&src,W,H,H-1,2,out.data())&&exactImage(sentinelFrame,out),"out of range rows rejected without writes");
 check(!sm::renderRows(p,source,&src,W,H,H-1,std::numeric_limits<int>::max(),out.data())&&exactImage(sentinelFrame,out),"overflow row count rejected");
 check(sm::renderRows(p,source,&src,W,H,H,0,out.data())&&exactImage(sentinelFrame,out),"zero rows are no-op");
 t.glowEnabled=true;t.glowAmount=.8;t.glowRadius=2;p=sm::plan(t,W,H);
 check(!sm::renderRows(p,source,&src,W,H,0,1,out.data())&&exactImage(sentinelFrame,out),"partial glow stripe rejected without writes");
 check(sm::renderRows(p,source,&src,W,H,0,H,out.data()),"full glow render allowed");
 std::vector<sm::Pixel> all(W*H);
 sm::render(p,source,&src,W,H,all.data());
 check(exactImage(all,out),"full glow result exact");

 // Analytical shutter samples of an isolated 1px impulse. The expected
 // support and premultiplied energy are independent of the implementation's
 // framePlans/interpolation sequence.
 sm::FrameRenderInput frame;
 frame.dimensions={W,H,W,H};frame.b.positionNormX=10.0/W;
 frame.progress.visibleDurationSeconds=1;frame.progress.visibleElapsedSeconds=.5;
 frame.progress.alignment=sm::ids::AlignmentMode::EntireClip;frame.progress.easing=sm::EasingMode::LINEAR;
 frame.sampleCount=3;frame.shutterSeconds=.6;
 sm::renderFrame(frame,impulse,nullptr,W,H,out.data());
 check(close(out[2],{.4/3,.2/3,.6/3,.8/3}),"shutter sample at x2");
 check(close(out[5],{.4/3,.2/3,.6/3,.8/3}),"shutter sample at x5");
 check(close(out[8],{.4/3,.2/3,.6/3,.8/3}),"shutter sample at x8");
 double alpha=0;for(auto p:out){check(valid(p),"shutter valid RGBA");alpha+=p.a;}
 check(std::abs(alpha-.8)<1e-10,"motion blur preserves impulse alpha energy");
 frame.shutterSeconds=0;
 sm::renderFrame(frame,impulse,nullptr,W,H,out.data());
 check(close(out[5],{.4,.2,.6,.8})&&close(out[2],{})&&close(out[8],{}),"zero shutter yields unblurred center sample");

 // Additional analytical feature coverage: the shipped 105 presets do not
 // exhaust every control (e.g. none sets gradient cycle speed or shaped
 // anticipation/overshoot; none exercises Manual/hold modes). These are
 // separate actual-render fixtures, not counted as bundled preset results.
 sm::FrameRenderInput manual;
 manual.dimensions={W,H,W,H};manual.a.opacity=0;manual.b.opacity=1;
 manual.progress.visibleDurationSeconds=2;manual.progress.visibleElapsedSeconds=.4;
 manual.progress.mode=sm::ids::ProgressMode::Manual;manual.progress.manualProgress=.35;
 manual.progress.easing=sm::EasingMode::SPRING;manual.progress.curve.anticipation=.3;
 sm::renderFrame(manual,solid,&src,W,H,out.data());
 check(close(out[0],{.4*.35,.2*.35,.6*.35,.8*.35}),"manual progress bypasses timing and easing");
 manual.progress.mode=sm::ids::ProgressMode::HoldA;
 sm::renderFrame(manual,solid,&src,W,H,out.data());
 check(transparent(out),"hold A actual opacity endpoint");
 manual.progress.mode=sm::ids::ProgressMode::HoldB;
 sm::renderFrame(manual,solid,&src,W,H,out.data());
 check(close(out[0],{.4,.2,.6,.8}),"hold B actual opacity endpoint");
 sm::FrameRenderInput shaped;
 shaped.dimensions={W,H,W,H};shaped.a.positionNormX=5.0/W;shaped.b.positionNormX=9.0/W;
 shaped.progress.visibleDurationSeconds=1;shaped.progress.alignment=sm::ids::AlignmentMode::EntireClip;
 shaped.progress.easing=sm::EasingMode::LINEAR;shaped.progress.curve.anticipation=.25;
 shaped.progress.curve.overshoot=.25;shaped.progress.visibleElapsedSeconds=1./6;
 sm::renderFrame(shaped,impulse,nullptr,W,H,out.data());
 check(close(out[4],{.4,.2,.6,.8})&&close(out[5],{}),"anticipation extrapolates actual geometry before state A");
 shaped.progress.visibleElapsedSeconds=5./6;
 sm::renderFrame(shaped,impulse,nullptr,W,H,out.data());
 check(close(out[10],{.4,.2,.6,.8})&&close(out[9],{}),"overshoot extrapolates actual geometry beyond state B");

 sm::FrameRenderInput cycle;
 cycle.dimensions={W,H,W,H};cycle.progress.visibleDurationSeconds=1;
 cycle.effectsA.strokeEnabled=cycle.effectsB.strokeEnabled=true;
 cycle.effectsA.strokeColor1=cycle.effectsB.strokeColor1={1,0,0,1};
 cycle.effectsA.strokeColor2=cycle.effectsB.strokeColor2={0,0,1,1};
 cycle.effectsA.strokeWidth=cycle.effectsB.strokeWidth=1;
 cycle.gradientCycleSpeed=1;
 auto clear=[](void*,int,int){return sm::Pixel{};};
 cycle.progress.visibleElapsedSeconds=.25;
 sm::renderFrame(cycle,clear,nullptr,W,H,out.data());
 check(close(out[0],{.75,0,.25,1}),"one-Hz stroke gradient phase at quarter second");
 cycle.progress.visibleElapsedSeconds=.75;
 sm::renderFrame(cycle,clear,nullptr,W,H,out.data());
 check(close(out[0],{.25,0,.75,1}),"one-Hz stroke gradient phase at three-quarter second");
 cycle.progress.visibleElapsedSeconds=1.25;
 sm::renderFrame(cycle,clear,nullptr,W,H,out.data());
 check(close(out[0],{.75,0,.25,1}),"stroke gradient phase wraps after one second");

 sm::RendererTransformState shadow;
 shadow.shadowOpacity=.5;shadow.shadowDistance=2;shadow.shadowAngleDeg=0;shadow.shadowSoftness=0;
 sm::render(sm::plan(shadow,W,H),impulse,nullptr,W,H,out.data());
 check(close(out[0],{.4,.2,.6,.8}),"shadow preserves foreground content");
 check(close(out[2],{0,0,0,.4}),"transparent shifted shadow is black with expected alpha");

 // Normalized geometry remains screen-relative when dimensions change,
 // including a different source aspect ratio from sequence output.
 for(const auto& dims: {std::pair{32,20},std::pair{64,40},std::pair{20,32}}){
  const auto [width,height]=dims;
  sm::FrameRenderInput normalized;
  normalized.dimensions={width,height,13,9};
  normalized.a.positionNormX=normalized.b.positionNormX=.25;
  normalized.a.positionNormY=normalized.b.positionNormY=.5;
  std::vector<sm::Pixel> image(static_cast<size_t>(width)*height);
  sm::renderFrame(normalized,impulse,nullptr,width,height,image.data());
  check(close(image[static_cast<size_t>(height/2)*width+width/4],{.4,.2,.6,.8}),"normalized output position across dimensions");
 }

 std::printf("Quality regression: %d failures\n",failed);
 return failed?1:0;
}
