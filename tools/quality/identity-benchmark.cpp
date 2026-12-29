// Native world identity throughput. Excludes host conversion and transfer.
#include "statemotion_world_pixels.hpp"
#include "frame_render.hpp"
#include <cstdio>
#include <chrono>
using namespace statemotion;
struct Input { int width; std::vector<Pixel> pixels; };
int main(int argc,char** argv) {
    if(argc!=4)return 2;
    const int w=std::stoi(argv[1]),h=std::stoi(argv[2]);
    if(w<1||w>8192||h<1||h>8192)return 2;
    const bool exact=std::string(argv[3])=="exact";
    std::vector<unsigned char> source(size_t(w)*h*4),dest(source.size());
    for(size_t i=0;i<source.size();++i)source[i]=static_cast<unsigned char>(i%253);
    constexpr world::WorldLayout layout{world::WorldDepth::Eight,world::ChannelOrder::BGRA,world::AlphaEncoding::Straight};
    FrameRenderInput f;
    f.dimensions={w,h,w,h};
    f.progress.alignment=ids::AlignmentMode::EntireClip;
    f.progress.visibleDurationSeconds=1;
    f.progress.visibleElapsedSeconds=.5;
    auto sample=[](void* user,int x,int y){auto& i=*static_cast<Input*>(user);return i.pixels[size_t(y)*i.width+x];};
    double times[3];
    size_t changed=0,visibleChanged=0;
    for(int run=-1;run<3;++run) {
        auto start=std::chrono::steady_clock::now();
        if(exact) {
#ifdef SM_BASELINE
            return 2;
#else
            if(!world::copyIdentityWorld(framePlans(f),source.data(),w,h,4*w,layout,dest.data(),w,h,4*w,layout))return 3;
#endif
        } else {
            Input input{w,{}};
            world::worldToPixels(source.data(),w,h,4*w,layout,input.pixels);
            std::vector<Pixel> output(size_t(w)*h);
            renderFrame(f,sample,&input,w,h,output.data(),{true,4,256*1024});
            world::pixelsToWorld(output,dest.data(),w,h,4*w,layout);
        }
        if(run>=0)times[run]=std::chrono::duration<double,std::milli>(std::chrono::steady_clock::now()-start).count();
        changed=visibleChanged=0;
        for(size_t i=0;i<source.size();++i)if(source[i]!=dest[i]){
            ++changed;
            if(source[i/4*4+3])++visibleChanged;
        }
    }
    std::sort(times,times+3);
    std::printf("%dx%d %s median_ms=%.3f changed_bytes=%zu visible_changed_bytes=%zu\n",w,h,argv[3],times[1],changed,visibleChanged);
    return visibleChanged||(exact&&changed)?1:0;
}
