// Reproducible SDK-free software renderer benchmark. Never reports GPU or
// Premiere playback/export timings: only the exact renderer functions here.
#include "parallel_render.hpp"
#include <chrono>
#include <cmath>
#include <cstdlib>
#include <cstring>
#include <iomanip>
#include <iostream>
#include <limits>
#include <stdexcept>
#include <string>
#include <vector>
using namespace statemotion;
namespace {
Pixel synthetic(void*,int x,int y) {
    // Deterministic, premultiplied test pattern without storing a second frame.
    const double a=0.25+0.75*(double((x/8+y/8)%17)/16);
    return {a*double(x%251)/250,a*double(y%241)/240,a*.35,a};
}
struct Digest {
    long double r=0,g=0,b=0,a=0;
    std::vector<Pixel> checkpoints;
    bool finite=true;
};
Digest digest(const std::vector<Pixel>& p) {
    Digest d;
    d.checkpoints.reserve(16000);
    const auto step=std::max<std::size_t>(1,p.size()/16000);
    for (std::size_t i=0;i<p.size();++i) {
        const auto x=p[i]; d.finite=d.finite&&std::isfinite(x.r)&&std::isfinite(x.g)&&std::isfinite(x.b)&&std::isfinite(x.a);
        d.r+=x.r; d.g+=x.g; d.b+=x.b; d.a+=x.a;
        if (i%step==0) d.checkpoints.push_back(x);
    }
    return d;
}
double compare(const Digest& a,const Digest& b,std::size_t count) {
    if (!a.finite||!b.finite||a.checkpoints.size()!=b.checkpoints.size())
        return std::numeric_limits<double>::infinity();
    double err=0;
    for(auto pair:{std::pair<long double,long double>{a.r,b.r},{a.g,b.g},{a.b,b.b},{a.a,b.a}})
        err=std::max(err,static_cast<double>(std::abs(pair.first-pair.second)/count));
    for(std::size_t i=0;i<a.checkpoints.size();++i) {
        const auto x=a.checkpoints[i],y=b.checkpoints[i];
        for(auto pair:{std::pair<double,double>{x.r,y.r},{x.g,y.g},{x.b,y.b},{x.a,y.a}})
            err=std::max(err,std::abs(pair.first-pair.second));
    }
    return err;
}
int positive(const char* text,int max) {
    std::size_t consumed=0; std::string value{text};
    int n=std::stoi(value,&consumed);
    if (n<=0||n>max||consumed!=value.size()) throw std::invalid_argument("argument out of range");
    return n;
}
using Clock=std::chrono::steady_clock;
}
int main(int argc,char** argv) {
    try {
        if(argc<3||argc>6) throw std::invalid_argument(
            "usage: bench-parallel-render WIDTH HEIGHT [WORKERS=4] [RUNS=3] [identity|transform|mask|stroke|shadow|glow]");
        const int width=positive(argv[1],8192),height=positive(argv[2],8192);
        const unsigned workers=argc>3?static_cast<unsigned>(positive(argv[3],32)):4;
        const int runs=argc>4?positive(argv[4],15):3;
        const std::string mode=argc>5?argv[5]:"transform";
        if(mode!="identity"&&mode!="transform"&&mode!="mask"&&mode!="stroke"&&mode!="shadow"&&mode!="glow")
            throw std::invalid_argument("unknown fixture");
        RendererTransformState t;
        if(mode!="identity") {
            t.positionX=.56*width;t.positionY=.47*height;t.anchorX=.5*width;t.anchorY=.51*height;
            t.scaleX=.86;t.scaleY=1.07;t.rotationDeg=8.37;t.opacity=.89;
        }
        if(mode=="mask"||mode=="stroke"||mode=="shadow"||mode=="glow") {
            t.cropTop=.07;t.cropBottom=.09;t.cropLeft=.06;t.cornerRadius=.17;
        }
        if(mode=="stroke") { t.strokeEnabled=true;t.strokeWidth=3.5;t.strokeColor2={.2,.8,.3,.7}; }
        if(mode=="shadow") {t.shadowOpacity=.55;t.shadowDistance=7.3;t.shadowSoftness=2;}
        if(mode=="glow") {t.glowEnabled=true;t.glowAmount=.45;t.glowRadius=11;}
        const auto p=plan(t,width,height);
        std::vector<Pixel> frame(static_cast<std::size_t>(width)*height);
        std::vector<double> serialTimes, parallelTimes;
        double error=0; unsigned minWorkers=workers,maxWorkers=0;
        // Warm both paths once; measure renderer only on alternating order
        // so allocation, digest and first-touch are excluded from timings.
        render(p,synthetic,nullptr,width,height,frame.data());
        cpu::renderParallel(p,synthetic,nullptr,width,height,frame.data(),frame.size(),{true,workers,256*1024});
        Digest serialDigest, parallelDigest;
        const auto run=[&](bool parallel) {
            const auto start=Clock::now();
            cpu::RenderReceipt used;
            if(parallel) used=cpu::renderParallel(p,synthetic,nullptr,width,height,frame.data(),frame.size(),{true,workers,256*1024});
            else render(p,synthetic,nullptr,width,height,frame.data());
            const auto end=Clock::now();
            const double ms=std::chrono::duration<double,std::milli>(end-start).count();
            if(parallel) {
                parallelTimes.push_back(ms);minWorkers=std::min(minWorkers,used.workers);maxWorkers=std::max(maxWorkers,used.workers);
                parallelDigest=digest(frame);
            } else {
                serialTimes.push_back(ms);serialDigest=digest(frame);
            }
        };
        for(int i=0;i<runs;++i) {
            if(i%2==0) {run(false);run(true);} else {run(true);run(false);}
            error=std::max(error,compare(serialDigest,parallelDigest,frame.size()));
        }
        const auto median=[](std::vector<double> values) {
            std::sort(values.begin(),values.end()); const auto n=values.size();
            return n%2?values[n/2]:(values[n/2]+values[n/2-1])/2;
        };
        const double s=median(serialTimes), m=median(parallelTimes);
        std::cout<<std::fixed<<std::setprecision(3)
            <<"fixture="<<mode<<" resolution="<<width<<"x"<<height
            <<" runs="<<runs<<" workers_requested="<<workers
            <<" hardware_threads="<<std::thread::hardware_concurrency()
            <<" workers_actual_min="<<minWorkers<<" workers_actual_max="<<maxWorkers
            <<" output_bytes="<<frame.size()*sizeof(Pixel)
            <<" serial_median_ms="<<s<<" parallel_median_ms="<<m
            <<" speedup="<<(s/m)
            <<std::scientific<<std::setprecision(6)
            <<" digest_sample_max_error="<<error<<"\n";
        return error>2e-10?1:0;
    } catch(const std::exception& e) {
        std::cerr<<"Benchmark failed: "<<e.what()<<"\n"; return 2;
    }
}
