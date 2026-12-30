// Runs the actual production CPU renderer against each current shipped preset.
// The input scenarios and independent preview-side progress values are generated
// from the canonical preset library by verify-presets.ts, not hand-picked.
#include "frame_render.hpp"
#include "statemotion_native_adapter.hpp"
#include "statemotion_host_time.hpp"
#include "statemotion_render_input.hpp"
#include <algorithm>
#include <array>
#include <fstream>
#include <iterator>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <limits>
#include <map>
#include <stdexcept>
#include <string>
#include <vector>

namespace sm = statemotion;
struct Scenario {
    std::string id, variant;
    sm::FrameRenderInput input;
    double linear, eased;
    std::vector<double> sampledEased;
};

#include "preset_quality_fixtures.hpp"

struct Source {
    int w, h;
    int calls = 0;
    bool outOfBounds = false;
    const unsigned char* rgb=nullptr;
};
sm::Pixel pattern(void* ptr, int x, int y) {
    auto& s = *static_cast<Source*>(ptr);
    ++s.calls;
    if (x < 0 || y < 0 || x >= s.w || y >= s.h) {
        s.outOfBounds = true;
        return {};
    }
    if(s.rgb){
        const auto* c=s.rgb+3*(y*s.w+x);
        return {c[0]/255.,c[1]/255.,c[2]/255.,1};
    }
    // Original asymmetric, semitransparent test footage with distinct colors
    // and transparent areas. Not a reference product asset.
    const double u = static_cast<double>(x) / s.w;
    const double v = static_cast<double>(y) / s.h;
    if (u < .08 || v < .1 || u > .9 || v > .87 ||
        (u > .45 && u < .65 && v > .2 && v < .42)) return {};
    double a = ((x + 2 * y) % 5 < 2) ? .4 : .9;
    return {a * (.15 + .7 * u), a * (.2 + .65 * v), a * (u > v ? .8 : .1), a};
}
void require(bool ok, const Scenario& s, const char* what) {
    if (!ok) throw std::runtime_error(s.id + " (" + s.variant + "): " + what);
}

bool close(sm::Pixel a, sm::Pixel b, double epsilon=1e-8) {
    return std::abs(a.r-b.r)<=epsilon && std::abs(a.g-b.g)<=epsilon &&
           std::abs(a.b-b.b)<=epsilon && std::abs(a.a-b.a)<=epsilon;
}

std::vector<sm::Pixel> reference(const Scenario& s, Source& src) {
    const auto& frame = s.input;
    const int width=frame.dimensions.outputW, height=frame.dimensions.outputH;
    const int n=static_cast<int>(s.sampledEased.size());
    require(n>=1 && n<=64,s,"bad expected samples");
    std::vector<sm::Pixel> out(static_cast<size_t>(width)*height), tmp(out.size());
    for(int i=0; i<n; ++i) {
        const double t=s.sampledEased[static_cast<size_t>(i)];
        const auto canon=sm::interpolateCanonical(frame.a,frame.b,t);
        const auto geometry=sm::raster::toRendererTransformState(canon,frame.dimensions);
        auto state=sm::interpolate(frame.effectsA,frame.effectsB,t);
        state.positionX=geometry.positionX; state.positionY=geometry.positionY;
        state.scaleX=geometry.scaleX; state.scaleY=geometry.scaleY;
        state.rotationDeg=geometry.rotationDeg;
        state.anchorX=geometry.anchorX; state.anchorY=geometry.anchorY; state.opacity=geometry.opacity;
        const double offset=n==1?0:(static_cast<double>(i)/(n-1)-.5)*frame.shutterSeconds;
        state.strokeGradientPhaseOffset=(frame.progress.visibleElapsedSeconds+offset)*frame.gradientCycleSpeed;
        sm::render(sm::plan(state,src.w,src.h),pattern,&src,width,height,tmp.data());
        for(size_t p=0; p<out.size(); ++p) {
            out[p].r+=tmp[p].r/n; out[p].g+=tmp[p].g/n;
            out[p].b+=tmp[p].b/n; out[p].a+=tmp[p].a/n;
        }
    }
    return out;
}
struct Totals {int frames=0; int visible=0; double maxAlpha=0,maxPixelError=0,maxProgressError=0;};
// Each contact-sheet row shows 5 frames from the 60fps, 3.5s render context
// on a neutral checkerboard. The map order matches the TSV report.
constexpr int contactWidth=64,contactHeight=36,contactColumns=5,contactGap=2;
using Filmstrip=std::array<std::vector<sm::Pixel>,contactColumns>;
int contactColumn(const Scenario& s) {
    constexpr std::array<int,contactColumns> ticks{0,52,105,157,210};
    for(int i=0;i<contactColumns;++i)
        if(s.variant=="64x36/44x36@60/1:"+std::to_string(ticks[i])+"/210")return i;
    return -1;
}
void writeContactSheet(const char* file,const std::map<std::string,Filmstrip>& rows) {
    const int w=contactColumns*(contactWidth+contactGap)-contactGap;
    const int h=static_cast<int>(rows.size())*(contactHeight+contactGap)-contactGap;
    std::ofstream f(file,std::ios::out|std::ios::binary);
    if(!f)throw std::runtime_error("could not create contact sheet");
    f<<"P6\n"<<w<<" "<<h<<"\n255\n";
    auto channel=[](double v){return static_cast<unsigned char>(std::lround(255*std::clamp(v,0.0,1.0)));};
    for(auto row=rows.begin();row!=rows.end();++row) {
        for(int y=0;y<contactHeight;++y) {
            for(int col=0;col<contactColumns;++col) {
                const auto& frame=row->second[static_cast<size_t>(col)];
                if(frame.size()!=contactWidth*contactHeight)throw std::runtime_error("incomplete contact sheet row: "+row->first);
                for(int x=0;x<contactWidth;++x) {
                    auto p=frame[static_cast<size_t>(y)*contactWidth+x];
                    const double checker=((x/6+y/6)%2==0)?.18:.35;
                    const unsigned char rgb[3]={channel(p.r+checker*(1-p.a)),channel(p.g+checker*(1-p.a)),channel(p.b+checker*(1-p.a))};
                    f.write(reinterpret_cast<const char*>(rgb),3);
                }
                if(col<contactColumns-1)for(int g=0;g<contactGap;++g)f.write("\0\0\0",3);
            }
        }
        if(std::next(row)!=rows.end())for(int g=0;g<contactGap*w;++g)f.write("\0\0\0",3);
    }
    if(!f)throw std::runtime_error("could not write contact sheet");
}
#include "soft-exit-proof.hpp"

// Use the seven timeline samples from the 3.5 second context for each
// preset. Transparent endpoints are allowed, an entirely black strip is not.
void checkFootage(const std::vector<Scenario>& scenarios,size_t count){
    constexpr int w=160,h=90,n=w*h;
    std::ifstream in("source.rgb",std::ios::binary);
    std::vector<unsigned char> bytes(7*n*3);
    if(!in.read(reinterpret_cast<char*>(bytes.data()),bytes.size()))throw std::runtime_error("Need seven RGB samples");
    std::ofstream out("render.rgba",std::ios::binary);
    std::map<std::string,int> frames;
    std::map<std::string,bool> visible;
    std::vector<sm::Pixel> pixels(n);
    for(auto s:scenarios){
        if(s.variant.find("64x36/44x36@60/1:")!=0)continue;
        const int index=frames[s.id]++;
        require(index<7,s,"unexpected footage sample");
        Source src{w,h,0,false,bytes.data()+index*n*3};
        s.input.dimensions={w,h,w,h};
        sm::renderFrame(s.input,pattern,&src,w,h,pixels.data());
        const auto expected=reference(s,src);
        require(!src.outOfBounds,s,"source access outside footage");
        for(int i=0;i<n;++i){
            const auto px=pixels[i];
            require(close(px,expected[i],1e-6),s,"decoded footage and direct render differ");
            for(double v:{px.r,px.g,px.b,px.a}){
                require(std::isfinite(v)&&v>=-1e-8&&v<=1+1e-8,s,"invalid RGBA");
                out.put(static_cast<char>(std::lround(v*255)));
            }
            if(std::max({px.r,px.g,px.b})>1./255)visible[s.id]=true;
        }
    }
    out.close();
    if(!out||frames.size()!=count)throw std::runtime_error("Incomplete footage test");
    for(const auto& [id,num]:frames)if(num!=7||!visible[id])throw std::runtime_error(id+" blank or incomplete strip");
}

int main(int argc,char** argv) {
    std::map<std::string,Totals> results;
    std::map<std::string,Filmstrip> contact;
    if(argc!=2 && !(argc==3 && (std::string(argv[2])=="soft-exit"||std::string(argv[2])=="footage"))){std::fprintf(stderr,"Usage: preset-quality <contact-sheet.ppm> [soft-exit|footage]\n");return 2;}
    try {
        const auto scenarios=makeScenarios();
        if(scenarios.empty())throw std::runtime_error("no preset scenarios generated");
        for(const Scenario& s:scenarios) {
            const auto& frame=s.input;
            const int width=frame.dimensions.outputW, height=frame.dimensions.outputH;
            Source src{frame.dimensions.sourceW,frame.dimensions.sourceH};
            auto result=sm::evaluateProgress(frame.progress);
            require(result.ok,s,"invalid native progress");
            require(std::abs(result.result.linearProgress-s.linear)<1e-6,s,"TS/C++ linear divergence");
            if(std::abs(result.result.easedProgress-s.eased)>=1e-6)
                std::fprintf(stderr,"eased C++=%.17g TS=%.17g mode=%d easing=%d linear=%.17g\n",
                    result.result.easedProgress,s.eased,static_cast<int>(frame.progress.mode),static_cast<int>(frame.progress.easing),result.result.linearProgress);
            require(std::abs(result.result.easedProgress-s.eased)<1e-6,s,"TS/C++ easing divergence");
            const size_t size=static_cast<size_t>(width)*height;
            std::vector<sm::Pixel> actual(size), repeat(size);
            sm::renderFrame(frame,pattern,&src,width,height,actual.data());
            sm::renderFrame(frame,pattern,&src,width,height,repeat.data());
            const auto expected=reference(s,src);
            require(!src.outOfBounds,s,"sampler access outside source");
            auto& totals=results[s.id]; ++totals.frames;
            totals.maxProgressError=std::max({totals.maxProgressError,std::abs(result.result.linearProgress-s.linear),
                std::abs(result.result.easedProgress-s.eased)});
            double maxAlpha=0;
            for(size_t p=0;p<size;++p) {
                const auto pixel=actual[p];
                require(std::isfinite(pixel.r)&&std::isfinite(pixel.g)&&std::isfinite(pixel.b)&&std::isfinite(pixel.a),s,"non-finite pixel");
                require(pixel.a>=-1e-9&&pixel.a<=1+1e-9&&pixel.r>=-1e-9&&pixel.g>=-1e-9&&pixel.b>=-1e-9,s,"negative/outside alpha");
                require(pixel.r<=pixel.a+1e-9&&pixel.g<=pixel.a+1e-9&&pixel.b<=pixel.a+1e-9,s,"invalid premultiplied alpha");
                require(close(pixel,repeat[p],0),s,"non-deterministic repeated render");
                require(close(pixel,expected[p],1e-6),s,"render differs from direct CPU render with TS progress");
                totals.maxPixelError=std::max({totals.maxPixelError,std::abs(pixel.r-expected[p].r),
                    std::abs(pixel.g-expected[p].g),std::abs(pixel.b-expected[p].b),std::abs(pixel.a-expected[p].a)});
                maxAlpha=std::max(maxAlpha,pixel.a);
            }
            totals.visible += maxAlpha>1e-8;
            totals.maxAlpha=std::max(totals.maxAlpha,maxAlpha);
            const int column=contactColumn(s);
            if(column>=0)contact[s.id][static_cast<size_t>(column)]=actual;
        }
        bool anyBlank=false;
        for(const auto& [id,t]:results) {
            // A future deliberate A/B fully-transparent preset must be called out
            // rather than silently counted as quality certified.
            if(!t.visible)anyBlank=true;
            std::printf("%s\t%d\t%d\t%.9g\t%.17g\t%.17g\n",id.c_str(),t.frames,t.visible,t.maxAlpha,t.maxPixelError,t.maxProgressError);
        }
        if(anyBlank)throw std::runtime_error("a preset is fully transparent in every sampled frame; review intent");
        if(contact.size()!=results.size())throw std::runtime_error("missing contact sheet preset");
        writeContactSheet(argv[1],contact);
        if(argc==3&&std::string(argv[2])=="footage")checkFootage(scenarios,results.size());
        else if(argc==3)softExitProof(scenarios);
        std::printf("Verified %zu unique presets, %zu render scenarios\n",results.size(),scenarios.size());
        return 0;
    } catch(const std::exception& e) {
        std::fprintf(stderr,"%s\n",e.what());
        return 1;
    }
}
