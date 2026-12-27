#include "frame_render.hpp"
#include <chrono>
#include <cstdio>
#include <vector>
#include <cstdint>
#include <cstring>
using namespace statemotion;
Pixel source(void*,int x,int y){double a=double((x*13+y*7)%31)/30;return {.51*a,.21*a,.34*a,a};}
int main(int argc,char**argv){
 const int w=argc>1?std::atoi(argv[1]):1920,h=w*9/16;
 FrameRenderInput f;f.dimensions={w,h,w,h};f.progress.alignment=ids::AlignmentMode::EntireClip;f.progress.visibleDurationSeconds=1;f.progress.visibleElapsedSeconds=.5;f.progress.easing=EasingMode::LINEAR;
 f.a.positionNormX=.4;f.b.positionNormX=.6;f.a.scaleX=.8;f.b.scaleY=.9;f.b.rotationRadians=.35;f.sampleCount=5;f.shutterSeconds=.15;
 std::vector<Pixel> pixels(static_cast<size_t>(w)*h);
 auto start=std::chrono::steady_clock::now();renderFrame(f,source,nullptr,w,h,pixels.data(),{true,4,256*1024});auto end=std::chrono::steady_clock::now();
 uint64_t hash=1469598103934665603ull;for(const auto px:pixels){uint64_t bits[4];std::memcpy(bits,&px,sizeof(bits));for(auto b:bits){hash^=b;hash*=1099511628211ull;}}
 std::printf("%dx%d five shutter samples elapsed=%.3fms digest=%016llx\n",w,h,std::chrono::duration<double,std::milli>(end-start).count(),static_cast<unsigned long long>(hash));
}
