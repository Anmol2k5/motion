// StateMotion - host world <-> renderer Pixel adapter (pure, SDK-free).
//
// Decode the explicit host pixel format, layout, alpha convention and row
// orientation into the renderer's canonical premultiplied RGBA pixels.
// The historical AE-style wrappers below preserve their positive-stride
// ARGB contract; actual Premiere formats use explicit WorldLayout metadata.

#pragma once

#ifndef STATEMOTION_WORLD_PIXELS_HPP
#define STATEMOTION_WORLD_PIXELS_HPP

#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <cmath>
#include <cstring>
#include <limits>
#include <stdexcept>
#include <vector>

#include "transform_render.h"

namespace statemotion {
namespace world {

enum class WorldDepth {
    Eight,   // PF_Pixel8:  A_u_char  per channel, 0..255
    Sixteen, // PF_Pixel16: A_u_short per channel, 0..PF_MAX_CHAN16 (32768)
    Float    // PF_PixelFloat: float per channel, already ~[0,1]
};

enum class ChannelOrder { ARGB, BGRA };
enum class AlphaEncoding { Premultiplied, Straight, Opaque };
struct WorldLayout {
    WorldDepth depth=WorldDepth::Eight;
    ChannelOrder order=ChannelOrder::ARGB;
    AlphaEncoding alpha=AlphaEncoding::Premultiplied;
    bool bottomUp=false;
};

// After Effects 16-bit worlds use 0..32768 (PF_MAX_CHAN16), not 0..65535.
constexpr double kMax8  = 255.0;
constexpr double kMax16 = 32768.0;

inline std::size_t bytesPerPixel(WorldDepth d) {
    switch (d) {
        case WorldDepth::Eight:   return 4;                   // 4 * u_char
        case WorldDepth::Sixteen: return 8;                   // 4 * u_short
        case WorldDepth::Float:   return 16;                  // 4 * float
    }
    return 0;
}

// Reject invalid metadata *before* any pointer arithmetic or vector sizing.
// The actual storage length remains an Adobe host guarantee: this checks the
// declared layout, not whether an arbitrary non-null pointer is mapped.
inline bool validWorld(const void *data, int w, int h, std::ptrdiff_t rowbytes,
                       WorldDepth depth) noexcept {
    const auto bpp = bytesPerPixel(depth);
    if (!data || w <= 0 || h <= 0 || rowbytes <= 0 || !bpp) return false;
    const auto max = static_cast<std::size_t>((std::numeric_limits<std::ptrdiff_t>::max)());
    const auto width = static_cast<std::size_t>(w), height = static_cast<std::size_t>(h);
    const auto stride = static_cast<std::size_t>(rowbytes);
    if (width > max / bpp) return false;
    const auto tight = width * bpp;
    if (stride < tight || height - 1 > (max - tight) / stride) return false;
    return height <= std::vector<statemotion::Pixel>().max_size() / width;
}

// A native world may have padded or signed rows. The host guarantees data
// points to its first physical row; this validates metadata and displacement
// before reading or writing. Never infer format from row padding.
inline bool validWorldLayout(const void *data, int w, int h, std::ptrdiff_t rowbytes,
                            WorldLayout layout) noexcept {
    if(layout.order!=ChannelOrder::ARGB&&layout.order!=ChannelOrder::BGRA)return false;
    if(layout.alpha!=AlphaEncoding::Premultiplied&&layout.alpha!=AlphaEncoding::Straight&&
       layout.alpha!=AlphaEncoding::Opaque)return false;
    if(rowbytes==(std::numeric_limits<std::ptrdiff_t>::min)())return false;
    // Bound pixel count before allocation: renderer still uses signed indices.
    if(w<=0||h<=0||w>(std::numeric_limits<int>::max)()/h)return false;
    return validWorld(data,w,h,rowbytes<0?-rowbytes:rowbytes,layout.depth);
}

inline int physicalRow(int y,int h,WorldLayout layout) noexcept {
    return layout.bottomUp?h-1-y:y;
}

// Converting straight alpha to premultiplied values loses the RGB of a
// completely transparent pixel. For a truly neutral operation keep the raw
// samples, including HDR headroom. The caller must first authorize clean pixels.
inline bool copyIdentityWorld(const std::vector<CpuRenderPlan>& plans,
        const void* source,int sw,int sh,std::ptrdiff_t srcStride,WorldLayout srcLayout,
        void* destination,int dw,int dh,std::ptrdiff_t dstStride,WorldLayout dstLayout,
        bool* verified=nullptr) {
    if(verified)*verified=false;
    if(sw!=dw||sh!=dh||srcLayout.depth!=dstLayout.depth||
       srcLayout.order!=dstLayout.order||srcLayout.alpha!=dstLayout.alpha||
       dstLayout.alpha==AlphaEncoding::Opaque||
       !validWorldLayout(source,sw,sh,srcStride,srcLayout)||
       !validWorldLayout(destination,dw,dh,dstStride,dstLayout)||plans.empty())return false;
    for(const auto& p:plans){
        if(p.srcW!=sw||p.srcH!=sh||!p.identityTransform||p.fullyTransparent||
           p.opacity!=1.0||p.hasCropMask||p.hasShadow||p.hasGlow||p.hasStroke)return false;
    }
    if(source==destination&&srcStride==dstStride&&srcLayout.bottomUp==dstLayout.bottomUp){
        if(verified)*verified=true;
        return true;
    }

    const auto bytes=std::size_t(sw)*bytesPerPixel(srcLayout.depth);
    const auto* src=static_cast<const unsigned char*>(source);
    auto* dst=static_cast<unsigned char*>(destination);
    const auto sourceRow=[&](int y){return src+physicalRow(y,sh,srcLayout)*srcStride;};
    const auto destRow=[&](int y){return dst+physicalRow(y,dh,dstLayout)*dstStride;};
    // Hosts may alias the two worlds. Row-wise memmove is insufficient if
    // writing one row would overwrite a different, unread source row.
    const auto address=[](const void* p){return reinterpret_cast<std::uintptr_t>(p);};
    const auto lowSrc=address(src+(std::min)(std::ptrdiff_t(0),(sh-1)*srcStride));
    const auto lowDst=address(dst+(std::min)(std::ptrdiff_t(0),(dh-1)*dstStride));
    const auto overlaps=lowSrc<=lowDst
        ? lowDst-lowSrc < (sh-1)*std::abs(srcStride)+bytes
        : lowSrc-lowDst < (dh-1)*std::abs(dstStride)+bytes;
    std::vector<unsigned char> saved;
    if(overlaps){
        saved.resize(bytes*sh);
        for(int y=0;y<sh;++y)std::memcpy(saved.data()+y*bytes,sourceRow(y),bytes);
    }
    for(int y=0;y<dh;++y)
        std::memcpy(destRow(y),overlaps?saved.data()+y*bytes:sourceRow(y),bytes);
    if(verified){
        *verified=true;
        for(int y=0;y<dh;++y)
            if(std::memcmp(destRow(y),overlaps?saved.data()+y*bytes:sourceRow(y),bytes)){
                *verified=false;
                break;
            }
    }
    return true;
}

inline statemotion::Pixel fromChannels(const double (&c)[4], WorldLayout layout) noexcept {
    const bool bgra=layout.order==ChannelOrder::BGRA;
    Pixel p{c[bgra?2:1],c[bgra?1:2],c[bgra?0:3],
            layout.alpha==AlphaEncoding::Opaque?1.0:c[bgra?3:0]};
    if(layout.alpha==AlphaEncoding::Straight){p.r*=p.a;p.g*=p.a;p.b*=p.a;}
    return p;
}

inline void worldToPixels(const void *data, int w, int h, std::ptrdiff_t rowbytes,
                          WorldLayout layout, std::vector<statemotion::Pixel> &out) {
    if(!validWorldLayout(data,w,h,rowbytes,layout))
        throw std::invalid_argument("Invalid StateMotion input world layout");
    out.resize(static_cast<std::size_t>(w)*h);
    const auto* base=static_cast<const unsigned char*>(data);
    for(int y=0;y<h;++y){
        const auto* row=base+static_cast<std::ptrdiff_t>(physicalRow(y,h,layout))*rowbytes;
        for(int x=0;x<w;++x){
            double c[4];
            if(layout.depth==WorldDepth::Eight){
                const auto* px=row+static_cast<std::size_t>(x)*4;
                for(int i=0;i<4;++i)c[i]=px[i]/kMax8;
            }else if(layout.depth==WorldDepth::Sixteen){
                std::uint16_t px[4];
                std::memcpy(px,row+static_cast<std::size_t>(x)*8,sizeof px);
                for(int i=0;i<4;++i)c[i]=px[i]/kMax16;
            }else{
                float px[4];
                std::memcpy(px,row+static_cast<std::size_t>(x)*16,sizeof px);
                for(int i=0;i<4;++i)c[i]=px[i];
            }
            out[static_cast<std::size_t>(y)*w+x]=fromChannels(c,layout);
        }
    }
}

inline double clamp01(double v) {
    if (std::isnan(v) || v < 0.0) return 0.0;
    if (v > 1.0) return 1.0;
    return v;
}

inline void toChannels(Pixel p,WorldLayout layout,double (&c)[4]) noexcept {
    if(layout.alpha==AlphaEncoding::Straight){
        if(std::isfinite(p.a)&&p.a>0.0){p.r/=p.a;p.g/=p.a;p.b/=p.a;}
        else{p.r=p.g=p.b=0.0;}
    }
    const bool bgra=layout.order==ChannelOrder::BGRA;
    c[bgra?2:1]=p.r;c[bgra?1:2]=p.g;c[bgra?0:3]=p.b;c[bgra?3:0]=p.a;
}

inline void pixelsToWorld(const std::vector<statemotion::Pixel> &in, void *data,
                          int w, int h, std::ptrdiff_t rowbytes, WorldLayout layout) {
    // Implicit-alpha buffers can be decoded as opaque, but an animation can
    // create transparency, so never choose them as destination.
    if(layout.alpha==AlphaEncoding::Opaque||!validWorldLayout(data,w,h,rowbytes,layout)||
       in.size()<static_cast<std::size_t>(w)*h)
        throw std::invalid_argument("Invalid StateMotion output world layout");
    auto* base=static_cast<unsigned char*>(data);
    for(int y=0;y<h;++y){
        auto* row=base+static_cast<std::ptrdiff_t>(physicalRow(y,h,layout))*rowbytes;
        for(int x=0;x<w;++x){
            double c[4];toChannels(in[static_cast<std::size_t>(y)*w+x],layout,c);
            if(layout.depth==WorldDepth::Eight){
                auto* px=row+static_cast<std::size_t>(x)*4;
                for(int i=0;i<4;++i)px[i]=static_cast<unsigned char>(clamp01(c[i])*kMax8+.5);
            }else if(layout.depth==WorldDepth::Sixteen){
                std::uint16_t px[4];
                for(int i=0;i<4;++i)px[i]=static_cast<std::uint16_t>(clamp01(c[i])*kMax16+.5);
                std::memcpy(row+static_cast<std::size_t>(x)*8,px,sizeof px);
            }else{
                float px[4];for(int i=0;i<4;++i)px[i]=static_cast<float>(c[i]);
                std::memcpy(row+static_cast<std::size_t>(x)*16,px,sizeof px);
            }
        }
    }
}

// Existing SDK-free AE tests/callers retain their original ARGB and
// positive-rowbyte contract. Production host uses the explicit layout.
inline void worldToPixels(const void *data,int w,int h,std::ptrdiff_t rowbytes,
                         WorldDepth depth,std::vector<Pixel>& out){
    if(!validWorld(data,w,h,rowbytes,depth))throw std::invalid_argument("Invalid StateMotion input world");
    worldToPixels(data,w,h,rowbytes,WorldLayout{depth},out);
}
inline void pixelsToWorld(const std::vector<Pixel>& in,void* data,int w,int h,
                         std::ptrdiff_t rowbytes,WorldDepth depth){
    if(!validWorld(data,w,h,rowbytes,depth))throw std::invalid_argument("Invalid StateMotion output world");
    pixelsToWorld(in,data,w,h,rowbytes,WorldLayout{depth});
}

// Deterministic, clipped pass-through on a different-size/depth destination.
// Source pixels must already have been read, so aliasing is safe.
inline void identityPixels(const std::vector<Pixel> &source, int sw, int sh,
                           std::vector<Pixel> &destination, int dw, int dh) {
    if (sw <= 0 || sh <= 0 || dw <= 0 || dh <= 0 ||
        &source == &destination ||
        static_cast<std::size_t>(sh) > source.size() / static_cast<std::size_t>(sw) ||
        static_cast<std::size_t>(dh) > destination.max_size() / static_cast<std::size_t>(dw))
        throw std::invalid_argument("Invalid StateMotion identity buffer");
    destination.assign(static_cast<std::size_t>(dw) * dh, Pixel{});
    const auto width = (std::min)(sw, dw);
    for (int y = 0; y < (std::min)(sh, dh); ++y)
        std::copy_n(source.data() + static_cast<std::size_t>(y) * sw, width,
                    destination.data() + static_cast<std::size_t>(y) * dw);
}

}  // namespace world
}  // namespace statemotion

#endif  // STATEMOTION_WORLD_PIXELS_HPP
