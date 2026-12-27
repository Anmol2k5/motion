#include "statemotion_watermark.hpp"
#include <cassert>
#include <cmath>
#include <cstdio>

using namespace statemotion;
using namespace statemotion::licensing;
int main() {
    for (const auto& size : {std::pair{1,1},std::pair{80,24},std::pair{192,108}}) {
        const auto count=static_cast<std::size_t>(size.first)*size.second;
        std::vector<Pixel> out(count);
        applyUnlicensedWatermark(out,size.first,size.second);
        std::size_t changed=0, bright=0;
        for (const auto& p:out) {
            assert(std::isfinite(p.a)&&p.a>=0&&p.a<=1);
            assert(p.r>=0&&p.r<=p.a&&p.g>=0&&p.g<=p.a&&p.b>=0&&p.b<=p.a);
            if(p.a>0) ++changed;
            if(p.r>0.8 && p.g>0.7) ++bright;
        }
        assert(changed>0);
        if(size.first>=80) assert(bright>0);
    }
    std::vector<Pixel> shortBuffer(1); bool threw=false;
    try { applyUnlicensedWatermark(shortBuffer,2,2); } catch(const std::invalid_argument&) { threw=true; }
    assert(threw);
    std::puts("Unlicensed output watermark: coverage, tiny frame, premultiplied alpha, checked bounds PASS");
}
