#pragma once

#include <algorithm>
#include <array>
#include <cstdint>
#include <stdexcept>
#include <vector>
#include "transform_render.h"

namespace statemotion::licensing {

// Original, font-independent 5x7 bitmap glyphs. A high-contrast badge remains
// readable on dark, light and transparent clips; diagonal bands cover the
// remainder. No data from any third-party watermark or UI.
inline std::array<std::uint8_t,7> glyph(char c) noexcept {
    switch(c) {
    case 'U': return {17,17,17,17,17,17,14};
    case 'N': return {17,25,25,21,19,19,17};
    case 'L': return {16,16,16,16,16,16,31};
    case 'I': return {31,4,4,4,4,4,31};
    case 'C': return {14,17,16,16,16,17,14};
    case 'E': return {31,16,16,30,16,16,31};
    case 'S': return {15,16,16,14,1,1,30};
    case 'D': return {30,17,17,17,17,17,30};
    default: return {};
    }
}

inline Pixel over(Pixel under, double r, double g, double b, double a) noexcept {
    const auto k=1.0-a;
    return {r*a+under.r*k,g*a+under.g*k,b*a+under.b*k,a+under.a*k};
}

inline void applyUnlicensedWatermark(std::vector<Pixel>& pixels,int width,int height) {
    if (width <= 0 || height <= 0 ||
        static_cast<std::size_t>(height)>pixels.size()/static_cast<std::size_t>(width))
        throw std::invalid_argument("Invalid watermark buffer");
    constexpr char label[]="UNLICENSED";
    constexpr int chars=sizeof(label)-1, glyphWidth=chars*6-1;
    const int scale=(std::max)(1,(std::min)({width/(glyphWidth+12),height/18,12}));
    const int badgeW=(glyphWidth+4)*scale, badgeH=11*scale;
    const auto band=(std::max)(6,(std::min)(width,height)/15);
    const int left=(width-badgeW)/2,top=(height-badgeH)/2;
    const bool fits=width>=badgeW && height>=badgeH;
    for(int y=0;y<height;++y) {
        for(int x=0;x<width;++x) {
            auto& p=pixels[static_cast<std::size_t>(y)*width+x];
            // A small image still has a visible overlay. Use 64-bit arithmetic
            // instead of int addition to avoid overflow for large dimensions.
            const auto diagonal=(static_cast<std::int64_t>(x)+y)%(2LL*band);
            if(diagonal<band/3 || (width<8 || height<8))
                p=over(p,0.97,0.63,0.08,0.34);
            if(!fits || x<left || y<top || x>=left+badgeW || y>=top+badgeH) continue;
            p=over(p,0.10,0.09,0.08,0.88);
            const int gx=(x-left)/scale-2,gy=(y-top)/scale-2;
            if(gx>=0 && gx<glyphWidth && gy>=0 && gy<7 && gx%6<5) {
                const auto bits=glyph(label[gx/6])[gy];
                if(bits & (1U<<(4-gx%6))) p=over(p,1.0,0.88,0.62,0.97);
            }
        }
    }
}

} // namespace statemotion::licensing
