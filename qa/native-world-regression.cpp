// SDK-free regression for the historical Premiere AEVideoFilter:11 stride
// overread. Uses real StateMotion conversions and renderer, not mock effects.
// A protected page immediately after the last valid world byte makes the old
// float-on-ARGB8 bug fail deterministically, independently of heap allocation.
#include "statemotion_world_pixels.hpp"
#include "transform_render.h"
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <random>
#include <stdexcept>
#include <vector>
#ifdef _WIN32
#define NOMINMAX
#include <windows.h>
#else
#include <sys/mman.h>
#include <unistd.h>
#endif

namespace {
using statemotion::Pixel;
using statemotion::world::WorldDepth;
constexpr unsigned char sentinel = 0xcd;

class GuardedWorld {
    unsigned char* mapping_ = nullptr;
    unsigned char* data_ = nullptr;
    size_t mappingSize_ = 0;
public:
    explicit GuardedWorld(size_t bytes) {
#ifdef _WIN32
        SYSTEM_INFO info{};
        GetSystemInfo(&info);
        const size_t page = info.dwPageSize;
#else
        const auto nativePage = sysconf(_SC_PAGESIZE);
        if (nativePage <= 0) throw std::runtime_error("No page size");
        const size_t page = static_cast<size_t>(nativePage);
#endif
        const size_t usable = ((bytes + page - 1) / page) * page;
        mappingSize_ = usable + 2 * page;
#ifdef _WIN32
        mapping_ = static_cast<unsigned char*>(VirtualAlloc(nullptr, mappingSize_, MEM_RESERVE, PAGE_NOACCESS));
        if (!mapping_) throw std::runtime_error("VirtualAlloc reserve failed");
        if (!VirtualAlloc(mapping_ + page, usable, MEM_COMMIT, PAGE_READWRITE)) {
            VirtualFree(mapping_, 0, MEM_RELEASE);
            throw std::runtime_error("VirtualAlloc commit failed");
        }
#else
        auto* map = mmap(nullptr, mappingSize_, PROT_NONE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
        if (map == MAP_FAILED) throw std::runtime_error("mmap failed");
        mapping_ = static_cast<unsigned char*>(map);
        if (mprotect(mapping_ + page, usable, PROT_READ | PROT_WRITE) != 0) {
            munmap(mapping_, mappingSize_);
            throw std::runtime_error("mprotect failed");
        }
#endif
        data_ = mapping_ + page + usable - bytes;
        std::memset(mapping_ + page, sentinel, usable);
    }
    GuardedWorld(const GuardedWorld&) = delete;
    GuardedWorld& operator=(const GuardedWorld&) = delete;
    ~GuardedWorld() {
#ifdef _WIN32
        VirtualFree(mapping_, 0, MEM_RELEASE);
#else
        munmap(mapping_, mappingSize_);
#endif
    }
    unsigned char* data() { return data_; }
};

void require(bool ok, const char* msg) { if (!ok) throw std::runtime_error(msg); }

// Compare the entire allocation against an independent snapshot. The two
// views overlap, use different padding, and can traverse rows in either order.
int exerciseIdentity() {
    using namespace statemotion;
    using namespace statemotion::world;
    std::mt19937 rng(0x1de17);
    constexpr int w=13, h=7;
    RendererTransformState t;
    t.positionX=t.anchorX=w/2.0;
    t.positionY=t.anchorY=h/2.0;
    std::vector<CpuRenderPlan> plans(3,plan(t,w,h));
    int count=0;
    for (auto depth : {WorldDepth::Eight, WorldDepth::Sixteen, WorldDepth::Float})
    for (auto order : {ChannelOrder::ARGB, ChannelOrder::BGRA})
    for (auto alpha : {AlphaEncoding::Premultiplied, AlphaEncoding::Straight})
    for (int flags=0; flags<16; ++flags)
    for (int shift : {-1,0,1}) {
        const bool sn=flags&1, dn=flags&2;
        const WorldLayout src{depth,order,alpha,bool(flags&4)};
        const WorldLayout dst{depth,order,alpha,bool(flags&8)};
        const size_t row=w*bytesPerPixel(depth), sp=row+3, dp=row+5;
        const size_t so=shift<0?row-1:0, d=shift>0?row-1:0;
        const size_t size=std::max(so+(h-1)*sp,d+(h-1)*dp)+row;
        GuardedWorld allocation(size);
        auto* base=allocation.data();
        for(size_t i=0;i<size;++i)base[i]=static_cast<unsigned char>(rng());
        const std::vector<unsigned char> before(base,base+size);
        auto expected=before;
        for(int y=0;y<h;++y){
            const auto sy=(sn!=src.bottomUp)?h-1-y:y;
            const auto dy=(dn!=dst.bottomUp)?h-1-y:y;
            std::memcpy(expected.data()+d+dy*dp,before.data()+so+sy*sp,row);
        }
        bool verified=true;
        const auto copy=[&](){
            return copyIdentityWorld(plans,
                base+so+(sn?h-1:0)*sp,w,h,(sn?-1:1)*std::ptrdiff_t(sp),src,
                base+d+(dn?h-1:0)*dp,w,h,(dn?-1:1)*std::ptrdiff_t(dp),dst,&verified);
        };
        plans[1].opacity=std::nextafter(1.0,0.0);
        require(!copy()&&!verified,"non-neutral temporal sample accepted");
        require(std::equal(before.begin(),before.end(),base),"rejected identity modified bytes");
        plans[1].opacity=1.0;
        require(copy()&&verified,"neutral temporal samples rejected");
        require(std::equal(expected.begin(),expected.end(),base),"overlap or padding corrupted");
        ++count;
    }
    return count;
}

// Encode expected ARGB independently of the production adapter, with all
// channels premultiplied. The production adapter must support byte-addressed
// data, including valid odd row strides for 16-bit and float components.
void put(unsigned char* p, WorldDepth depth, const unsigned* channels) {
    for (int c=0; c<4; ++c) {
        if (depth == WorldDepth::Eight) p[c] = static_cast<unsigned char>(channels[c]);
        else if (depth == WorldDepth::Sixteen) {
            uint16_t v = static_cast<uint16_t>(channels[c]);
            std::memcpy(p + 2*c, &v, 2);
        } else {
            float v = static_cast<float>(channels[c]) / 255.f;
            std::memcpy(p + 4*c, &v, 4);
        }
    }
}

struct Samples { const std::vector<Pixel>& data; int w; int h; };
Pixel sample(void* user, int x, int y) {
    const auto* s = static_cast<const Samples*>(user);
    require(x >= 0 && x < s->w && y >= 0 && y < s->h, "renderer requested out-of-world sample");
    return s->data[static_cast<size_t>(y)*s->w+x];
}

void exercise(WorldDepth depth, int w, int h, size_t inPadding, size_t outPadding, std::mt19937& rng) {
    using namespace statemotion;
    const auto bpp = world::bytesPerPixel(depth);
    const size_t inRow = static_cast<size_t>(w)*bpp + inPadding;
    const size_t outRow = static_cast<size_t>(w)*bpp + outPadding;
    GuardedWorld input(inRow*static_cast<size_t>(h));
    GuardedWorld output(outRow*static_cast<size_t>(h));
    const unsigned max = depth == WorldDepth::Sixteen ? 32768 : 255;
    std::vector<Pixel> expected(static_cast<size_t>(w)*h);
    for (int y=0; y<h; ++y) for (int x=0; x<w; ++x) {
        const unsigned a = rng() % (max + 1);
        const unsigned values[4] = {a, static_cast<unsigned>(rng() % (a+1)), static_cast<unsigned>(rng() % (a+1)), static_cast<unsigned>(rng() % (a+1))};
        put(input.data() + y*inRow + x*bpp, depth, values);
        expected[static_cast<size_t>(y)*w+x] = {double(values[1])/max, double(values[2])/max, double(values[3])/max, double(a)/max};
    }
    const std::vector<unsigned char> inputBefore(input.data(), input.data()+inRow*h);
    std::vector<Pixel> converted;
    world::worldToPixels(input.data(), w, h, static_cast<std::ptrdiff_t>(inRow), depth, converted);
    require(converted.size() == expected.size(), "unexpected world size");
    for (size_t i=0; i<converted.size(); ++i) {
        const Pixel p=converted[i], e=expected[i];
        require(std::abs(p.a-e.a)<1e-6 && std::abs(p.r-e.r)<1e-6 && std::abs(p.g-e.g)<1e-6 && std::abs(p.b-e.b)<1e-6, "wrong ARGB channel, depth or stride");
    }
    world::pixelsToWorld(converted, output.data(), w, h, static_cast<std::ptrdiff_t>(outRow), depth);
    require(std::equal(inputBefore.begin(), inputBefore.end(),input.data()), "input modified");
    for (int y=0; y<h; ++y) {
        require(std::memcmp(input.data()+y*inRow, output.data()+y*outRow, static_cast<size_t>(w)*bpp) == 0, "identity roundtrip altered sample bytes");
        for (size_t i=static_cast<size_t>(w)*bpp; i<outRow; ++i) require(output.data()[y*outRow+i] == sentinel, "output padding modified");
    }
    // The production pass-through path receives a canonical source buffer and
    // can clip or pad output dimensions. Verify it also round-trips through a
    // different host depth, leaving uncovered destination pixels transparent.
    const auto otherDepth=depth==WorldDepth::Eight?WorldDepth::Sixteen:depth==WorldDepth::Sixteen?WorldDepth::Float:WorldDepth::Eight;
    const auto otherBpp=world::bytesPerPixel(otherDepth);
    const int iw=w+1, ih=h+1;
    std::vector<Pixel> identity;
    world::identityPixels(converted,w,h,identity,iw,ih);
    const size_t identityRow=static_cast<size_t>(iw)*otherBpp+1;
    GuardedWorld identityWorld(identityRow*static_cast<size_t>(ih));
    world::pixelsToWorld(identity,identityWorld.data(),iw,ih,static_cast<std::ptrdiff_t>(identityRow),otherDepth);
    std::vector<Pixel> copied;
    world::worldToPixels(identityWorld.data(),iw,ih,static_cast<std::ptrdiff_t>(identityRow),otherDepth,copied);
    const double tol=otherDepth==WorldDepth::Eight?1.0/255.0:otherDepth==WorldDepth::Sixteen?1.0/32768.0:1e-6;
    for(int y=0;y<ih;++y) {
        for(int x=0;x<iw;++x){
            const auto actual=copied[static_cast<size_t>(y)*iw+x];
            const Pixel value=(x<w&&y<h)?converted[static_cast<size_t>(y)*w+x]:Pixel{};
            require(std::abs(actual.a-value.a)<=tol&&std::abs(actual.r-value.r)<=tol&&std::abs(actual.g-value.g)<=tol&&std::abs(actual.b-value.b)<=tol,"clipped identity/depth conversion mismatch");
            if(x>=w||y>=h)require(actual.a==0&&actual.r==0&&actual.g==0&&actual.b==0,"uncovered destination not transparent");
        }
        require(identityWorld.data()[y*identityRow+static_cast<size_t>(iw)*otherBpp]==sentinel,"identity output padding modified");
    }

    // Exercise actual transformed render with output dimensions changed, then
    // use a differently-strided host world. Not a claim about the Adobe ABI.
    const int dw=w+5, dh=h+3;
    RendererTransformState t;
    t.anchorX=w/2.0; t.anchorY=h/2.0;
    t.positionX=dw/2.0; t.positionY=dh/2.0;
    t.rotationDeg=17; t.scaleX=.8; t.scaleY=1.15; t.opacity=.65;
    auto p=plan(t,w,h); Samples ctx{converted,w,h};
    std::vector<Pixel> rendered(static_cast<size_t>(dw)*dh);
    render(p,sample,&ctx,dw,dh,rendered.data());
    for (auto v:rendered) {
        require(std::isfinite(v.a) && std::isfinite(v.r) && std::isfinite(v.g) && std::isfinite(v.b), "nonfinite render");
        require(v.a >= 0 && v.a <= .65+1e-9 && v.r >= 0 && v.g >= 0 && v.b >= 0 && v.r <= v.a+1e-9 && v.g <= v.a+1e-9 && v.b <= v.a+1e-9, "premultiplied render invariant failed");
    }
    const size_t dr=static_cast<size_t>(dw)*bpp+outPadding;
    GuardedWorld transformed(dr*static_cast<size_t>(dh));
    world::pixelsToWorld(rendered,transformed.data(),dw,dh,static_cast<std::ptrdiff_t>(dr),depth);
    for (int y=0; y<dh; ++y) for (size_t i=static_cast<size_t>(dw)*bpp; i<dr; ++i) require(transformed.data()[y*dr+i] == sentinel,"transformed padding modified");
}
}
int main() {
    std::mt19937 rng(0x51a7e);
    int cases=0;
    try {
        std::printf("PASS %d overlapping signed-stride identity cases\n", exerciseIdentity());
        for (auto depth:{WorldDepth::Eight, WorldDepth::Sixteen, WorldDepth::Float}) {
            const size_t align = depth == WorldDepth::Eight ? 1 : depth == WorldDepth::Sixteen ? 2 : 4;
            // Include 1x1, narrow, wide, odd dimensions, no padding, different
            // padded strides and worlds spanning multiple protected pages.
            for (int w:{1,3,17,64,127}) for(int h:{1,2,7,31}) for (size_t pad:{size_t(0),align,align+1,align*7}) {
                exercise(depth,w,h,pad, (pad==0?align*2:pad*2),rng);
                ++cases;
            }
        }
        std::printf("PASS %d guarded synthetic world/CPU renderer cases\n", cases);
        return 0;
    } catch(const std::exception& e) {std::fprintf(stderr,"FAIL case %d: %s\n",cases,e.what());return 1;}
}
