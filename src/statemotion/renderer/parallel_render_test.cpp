#include "parallel_render.hpp"
#include <array>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <future>
#include <limits>
#include <stdexcept>
#include <vector>

using namespace statemotion;
using namespace statemotion::cpu;
namespace {
constexpr int W = 211, H = 137, SW = 193, SH = 109;
struct Fixture {
    std::vector<Pixel> src;
    std::atomic<unsigned> samples{0};
    bool throwFromSource = false;
    Fixture() : src(SW * SH) {
        for(int y=0;y<SH;++y) for(int x=0;x<SW;++x) {
            double a = double((x*7+y*13)%101)/100;
            src[std::size_t(y)*SW+x]={a*double(x%29)/28,a*double(y%37)/36,a*.35,a};
        }
    }
};
Pixel sample(void* ptr,int x,int y) {
    auto& f = *static_cast<Fixture*>(ptr);
    if (x<0||x>=SW||y<0||y>=SH) throw std::runtime_error("source bounds");
    if (f.throwFromSource && y > 12) throw std::runtime_error("sampler failed");
    ++f.samples;
    return f.src[std::size_t(y)*SW+x];
}
void require(bool condition,const char* msg) {
    if (!condition) { std::fprintf(stderr,"FAIL: %s\n",msg); std::exit(1); }
}
void equalFrames(const std::vector<Pixel>& a,const std::vector<Pixel>& b) {
    double maxErr=0;
    for (std::size_t i=0;i<a.size();++i) {
        const auto x=a[i], y=b[i];
        for(auto pair: {std::pair<double,double>{x.r,y.r},{x.g,y.g},{x.b,y.b},{x.a,y.a}}) {
            require(std::isfinite(pair.first)&&std::isfinite(pair.second),"non-finite channel");
            maxErr=std::max(maxErr,std::abs(pair.first-pair.second));
        }
    }
    require(maxErr==0,"serial vs stripe output mismatch");
}
void compare(RendererTransformState t,bool expectGlow=false) {
    Fixture f;
    const auto p=plan(t,SW,SH);
    std::vector<Pixel> serial(W*H,{2,2,2,2}), tiled(W*H,{3,3,3,3});
    render(p,sample,&f,W,H,serial.data());
    auto receipt=renderParallel(p,sample,&f,W,H,tiled.data(),tiled.size(),{true,4,1});
    equalFrames(serial,tiled);
    require(receipt.workers>0 && receipt.workers<=4,"worker bound");
    if (expectGlow&&!p.fullyTransparent) require(receipt.execution==Execution::SerialGlow,"glow must not stripe");
    if (!expectGlow && !p.fullyTransparent && std::thread::hardware_concurrency()>1)
        require(receipt.execution==Execution::Parallel,"parallel path not exercised");
}
template<class Fn> void rejects(Fn fn,const char* why) {
    bool threw=false; try {fn();} catch(const std::exception&) {threw=true;}
    require(threw,why);
}
}
int main() {
    RendererTransformState identity;
    compare(identity);
    identity.opacity=.37;
    compare(identity);
    RendererTransformState t;
    t.positionX=83.14; t.positionY=55.67; t.anchorX=SW/2.0; t.anchorY=SH/3.0;
    t.scaleX=-.8; t.scaleY=1.4; t.rotationDeg=33.7; t.opacity=.83;
    compare(t);
    t.cropTop=.16; t.cropLeft=.05; t.cropBottom=.12; t.cornerRadius=.43;
    compare(t);
    t.shadowOpacity=.72; t.shadowDistance=9.3; t.shadowAngleDeg=132; t.shadowSoftness=1.9;
    compare(t);
    t.strokeEnabled=true; t.strokeWidth=3.2; t.strokeColor1={.9,.14,.36,.5};
    t.strokeColor2={.1,.98,.16,.8}; t.strokeGradientAngleDeg=37;
    t.strokeGradientPhaseOffset=.26;
    compare(t);
    t.glowEnabled=true; t.glowAmount=.6; t.glowRadius=18.1;
    compare(t,true);
    t.opacity=0;
    compare(t,true);
    // Geometry whose tiny scale magnifies any stripe reassociation.
    t.opacity=1;t.glowEnabled=false;t.strokeEnabled=false;t.shadowOpacity=0;
    t.scaleX=1e-8;t.scaleY=-1e-8;t.rotationDeg=29.123;
    t.positionX=81.00001;t.positionY=51.00001;t.anchorX=7.3;t.anchorY=2.4;
    compare(t);

    Fixture f;
    const auto p=plan(identity,SW,SH);
    std::vector<Pixel> pixels(W*H);
    auto receipt=renderParallel(p,sample,&f,W,H,pixels.data(),pixels.size());
    require(receipt.execution==Execution::SerialSampler&&receipt.workers==1,
            "untrusted sampler must stay on caller");
    auto empty=renderParallel(p,nullptr,nullptr,0,H,nullptr,0);
    require(empty.execution==Execution::Empty,"empty frame no-op");
    RendererTransformState invisible;invisible.opacity=0;
    for(auto& pixel:pixels)pixel={1,1,1,1};
    renderParallel(plan(invisible,SW,SH),nullptr,nullptr,W,H,pixels.data(),pixels.size(),{true,4,1});
    for(auto pixel:pixels)require(pixel.a==0&&pixel.r==0,"null sampler transparent fill");
    rejects([&]{renderParallel(p,sample,&f,W,H,pixels.data(),pixels.size()-1);},"short capacity");
    rejects([&]{renderParallel(p,nullptr,&f,W,H,pixels.data(),pixels.size());},"null sampler");
    rejects([&]{renderParallel(p,sample,&f,std::numeric_limits<int>::max(),2,pixels.data(),pixels.size());},"index overflow");

    // Errors cannot be swallowed in a background worker. A subsequent frame
    // must still succeed (worker budget recovered; no lingering writers).
    f.throwFromSource=true;
    rejects([&]{renderParallel(p,sample,&f,W,H,pixels.data(),pixels.size(),{true,4,1});},
            "worker sampler exception");
    f.throwFromSource=false;
    renderParallel(p,sample,&f,W,H,pixels.data(),pixels.size(),{true,4,1});
    std::vector<Pixel> baseline(W*H);
    render(p,sample,&f,W,H,baseline.data());
    equalFrames(baseline,pixels);
    // Independent MFR-like calls compete for a shared bounded worker budget.
    std::array<std::future<void>,3> concurrent;
    for(auto& job:concurrent) job=std::async(std::launch::async,[&]{
        Fixture local;
        std::vector<Pixel> output(W*H);
        auto r=renderParallel(p,sample,&local,W,H,output.data(),output.size(),{true,8,1});
        require(r.workers<=8,"process budget cap");
        equalFrames(baseline,output);
    });
    for(auto& job:concurrent) job.get();
    require(detail::activeBackgroundWorkers().load()==0,"worker budget leaked");
    std::puts("StateMotion parallel CPU parity, masking, gradient/shadow, glow fallback, worker failure and concurrent callers passed");
}
