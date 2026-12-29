#include "statemotion_world_pixels.hpp"
#include "frame_render.hpp"
#include <cassert>
#include <cstdio>
#include <cstdlib>
#include <array>
#include <limits>
using namespace statemotion;
using namespace statemotion::world;
namespace {
constexpr int W=4,H=3,Stride=19;
constexpr WorldLayout argb{WorldDepth::Eight,ChannelOrder::ARGB,AlphaEncoding::Premultiplied,false};
constexpr WorldLayout bgra{WorldDepth::Eight,ChannelOrder::BGRA,AlphaEncoding::Straight,true};
constexpr WorldLayout bgrx{WorldDepth::Eight,ChannelOrder::BGRA,AlphaEncoding::Opaque,true};
Pixel sample(void* p,int x,int y){return (*static_cast<std::vector<Pixel>*>(p))[static_cast<size_t>(y)*W+x];}
void require(bool ok,const char* label){if(!ok){std::fprintf(stderr,"FAIL %s\n",label);std::exit(1);}}
bool equal(Pixel a,Pixel b){return a.r==b.r&&a.g==b.g&&a.b==b.b&&a.a==b.a;}
bool close(Pixel a,Pixel b){return std::abs(a.r-b.r)+std::abs(a.g-b.g)+std::abs(a.b-b.b)+std::abs(a.a-b.a)<1e-12;}
}
int main(){
    // Asymmetric opaque bars with deliberately zero garbage in BGRX X bytes;
    // source words are bottom-up, padded and unaligned by one byte.
    std::array<unsigned char,H*Stride+2> src{},dst{},roundtrip{};
    src.fill(0xAB);dst.fill(0xDC);roundtrip.fill(0xEF);
    for(int y=0;y<H;++y)for(int x=0;x<W;++x){
        auto* q=&src[1+(H-1-y)*Stride+x*4];
        q[0]=static_cast<unsigned char>(20+y*50);q[1]=static_cast<unsigned char>(50+x*30);q[2]=static_cast<unsigned char>(240-x*30);q[3]=0;
    }
    // Straight BGRA with zero alpha can contain meaningful hidden RGB. The
    // legacy conversion would replace those bytes with black on a neutral frame.
    std::vector<CpuRenderPlan> neutral(3,plan(RendererTransformState{},W,H));
    std::array<unsigned char,H*Stride+2> packed;
    packed.fill(0xCC);
    bool compared=false;
    require(copyIdentityWorld(neutral,src.data()+1,W,H,Stride,bgra,
                              packed.data()+1+(H-1)*Stride,W,H,-Stride,bgra,&compared)&&compared,
            "signed neutral copy accepted and checked");
    for(int y=0;y<H;++y) {
        require(!std::memcmp(&src[1+y*Stride],&packed[1+(H-1-y)*Stride],W*4),"exact zero-alpha RGB");
        for(int j=W*4;j<Stride;++j)require(packed[1+y*Stride+j]==0xCC,"no padding writes");
    }
    auto overlap=src;
    require(copyIdentityWorld(neutral,overlap.data()+1,W,H,Stride,bgra,
                              overlap.data()+1+(H-1)*Stride,W,H,-Stride,bgra,&compared)&&compared,
            "overlapping reversed copy");
    for(int y=0;y<H;++y)
        require(!std::memcmp(&src[1+y*Stride],&overlap[1+(H-1-y)*Stride],W*4),"preserve unread source rows");
    auto original=packed;
    for(int failure=0;failure<5;++failure){
        auto candidate=neutral;
        auto& mid=candidate[1];
        if(failure==0)mid.identityTransform=false;
        if(failure==1)mid.opacity=.9999;
        if(failure==2)mid.fullyTransparent=true;
        if(failure==3)mid.hasGlow=true;
        if(failure==4)mid.hasStroke=true;
        require(!copyIdentityWorld(candidate,src.data()+1,W,H,Stride,bgra,packed.data()+1,W,H,Stride,bgra),
                "moving or non-neutral shutter sample must render");
    }
    require(!copyIdentityWorld(neutral,src.data()+1,W,H,Stride,bgra,packed.data()+1,W,H,Stride,argb),
            "different layout must render");
    require(!copyIdentityWorld(neutral,src.data()+1,W,H,Stride,bgra,packed.data()+1,W-1,H,Stride,bgra),
            "different dimensions must render");
    require(packed==original,"failed fast path leaves destination untouched");
    std::vector<Pixel> decoded;worldToPixels(src.data()+1,W,H,Stride,bgrx,decoded);
    for(int y=0;y<H;++y)for(int x=0;x<W;++x){
        auto p=decoded[y*W+x];
        require(p.a==1&&p.r==(240-x*30)/255.0&&p.g==(50+x*30)/255.0&&p.b==(20+y*50)/255.0,"X byte ignored and row/channel order normalized");
    }
    // Actual frame renderer, not just adapter roundtrip: default A/B identity,
    // then 50% opacity and one asymmetric translated pixel on a mismatched
    // destination layout. The old depth-only path misreads BGRX opacity.
    FrameRenderInput f;f.dimensions={W,H,W,H};f.progress.mode=ids::ProgressMode::HoldA;
    std::vector<Pixel> rendered(W*H);renderFrame(f,sample,&decoded,W,H,rendered.data());
    for(size_t i=0;i<rendered.size();++i)require(equal(rendered[i],decoded[i]),"default native plan keeps opaque source pixels");
    pixelsToWorld(rendered,dst.data()+1,W,H,Stride,argb);
    for(int y=0;y<H;++y)for(int x=0;x<W;++x){
        const auto* q=&dst[1+y*Stride+x*4];
        require(q[0]==255&&q[1]==240-x*30&&q[2]==50+x*30&&q[3]==20+y*50,"independent ARGB output on BGRX input");
    }
    f.a.opacity=.5;renderFrame(f,sample,&decoded,W,H,rendered.data());
    pixelsToWorld(rendered,roundtrip.data()+1,W,H,Stride,bgra);
    for(int y=0;y<H;++y)for(int x=0;x<W;++x){
        const auto* q=&roundtrip[1+(H-1-y)*Stride+x*4];
        require(q[0]==20+y*50&&q[1]==50+x*30&&q[2]==240-x*30&&q[3]==128,"straight BGRA output unpremultiplies color, stores scaled alpha");
    }
    std::vector<Pixel> straight;worldToPixels(roundtrip.data()+1,W,H,Stride,bgra,straight);
    require(close(straight.front(),{240.0/255*128/255,50.0/255*128/255,20.0/255*128/255,128.0/255}),"straight BGRA input premultiplied before effects");
    // The production PF_EffectWorld adapter preserves the host-delivered
    // row order rather than guessing raw PPix origin.
    constexpr WorldLayout nativeBg{WorldDepth::Eight,ChannelOrder::BGRA,AlphaEncoding::Straight,false};
    std::array<unsigned char,H*Stride+2> nativeRows{};nativeRows.fill(0xB4);
    pixelsToWorld(rendered,nativeRows.data()+1,W,H,Stride,nativeBg);
    require(nativeRows[1]==20&&nativeRows[1+(H-1)*Stride]==120,"explicit host row order preserved");
    std::vector<Pixel> nativeDecoded;worldToPixels(nativeRows.data()+1,W,H,Stride,nativeBg,nativeDecoded);
    for(size_t i=0;i<nativeDecoded.size();++i)require(equal(nativeDecoded[i],straight[i]),"host-native row-order alpha conversion");
    // Signed stride explicitly supported for host layout, with data at its
    // first physical row. Invert bottom-up storage independently of stride.
    std::array<unsigned char,H*Stride+2> reversed{};reversed.fill(0xC3);
    pixelsToWorld(rendered,reversed.data()+1+(H-1)*Stride,W,H,-Stride,bgra);
    std::vector<Pixel> reversedPixels;worldToPixels(reversed.data()+1+(H-1)*Stride,W,H,-Stride,bgra,reversedPixels);
    for(size_t i=0;i<straight.size();++i)require(equal(straight[i],reversedPixels[i]),"signed row geometry roundtrip");
    for(int y=0;y<H;++y){for(int i=W*4;i<Stride;++i){require(dst[1+y*Stride+i]==0xDC,"ARGB padding untouched");require(roundtrip[1+y*Stride+i]==0xEF,"BGRA padding untouched");require(reversed[1+y*Stride+i]==0xC3,"signed-stride padding untouched");}}
    require(src.front()==0xAB&&src.back()==0xAB&&dst.front()==0xDC&&dst.back()==0xDC&&roundtrip.front()==0xEF&&roundtrip.back()==0xEF&&reversed.front()==0xC3&&reversed.back()==0xC3,"guard bytes unchanged");
    bool rejected=false;try{pixelsToWorld(rendered,dst.data()+1,W,H,Stride,bgrx);}catch(const std::invalid_argument&){rejected=true;}
    require(rejected,"implicit alpha destination rejected, no fake transparent render");
    require(!validWorldLayout(src.data(),W,H,(std::numeric_limits<std::ptrdiff_t>::min)(),bgra),"signed stride overflow rejected");
    require(!validWorldLayout(src.data(),W,H,W*4-1,bgra),"short row rejected");
    require(!validWorldLayout(src.data(),W,H,Stride,{static_cast<WorldDepth>(99)}),"unknown depth rejected");
    require(!validWorldLayout(src.data(),W,H,Stride,{WorldDepth::Eight,static_cast<ChannelOrder>(99)}),"unknown channel order rejected");
    // Float BGRA and AE-style 16-bit retain correct precision/order as explicit
    // queried layouts, not as guessed stride depth. Float path not advertised.
    constexpr WorldLayout bgraf{WorldDepth::Float,ChannelOrder::BGRA,AlphaEncoding::Straight,true};
    std::array<float,4> high{3.0f,1.0f,2.0f,.25f};std::vector<Pixel> hdr;
    worldToPixels(high.data(),1,1,16,bgraf,hdr);require(equal(hdr.front(),{.5,.25,.75,.25}),"float BGRA HDR preserved during premultiply");
    std::array<float,4> highOut{};pixelsToWorld(hdr,highOut.data(),1,1,16,bgraf);require(high==highOut,"float BGRA roundtrip");
    std::puts("PASS real frame plan across BGRX/BGRA/ARGB, signed row layout, alpha, padding, HDR and invalid metadata");
}
