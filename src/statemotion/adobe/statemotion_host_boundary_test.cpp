#include "statemotion_world_pixels.hpp"
#include "statemotion_render_input.hpp"
#include <cassert>
#include <cstdio>
#include <limits>

using namespace statemotion;
using namespace statemotion::world;

template<typename Callback>
static void mustReject(Callback callback) {
    bool threw = false;
    try { callback(); } catch (const std::invalid_argument&) { threw = true; }
    assert(threw);
}

int main() {
    assert(raster::boundedSliderInt(1e300,1,64,1)==64);
    assert(raster::boundedSliderInt(-1e300,1,64,1)==1);
    assert(raster::boundedSliderInt(std::numeric_limits<double>::quiet_NaN(),1,64,1)==1);
    assert(raster::boundedSliderInt(9.8,1,64,1)==9);
    assert(raster::unitToByte(std::numeric_limits<double>::quiet_NaN())==0);
    unsigned char storage[64] = {};
    assert(validWorld(storage, 4, 4, 16, WorldDepth::Eight));
    assert(!validWorld(nullptr, 4, 4, 16, WorldDepth::Eight));
    assert(!validWorld(storage, 0, 1, 4, WorldDepth::Eight));
    assert(!validWorld(storage, -1, 1, 4, WorldDepth::Eight));
    assert(!validWorld(storage, 1, -1, 4, WorldDepth::Eight));
    assert(!validWorld(storage, 4, 4, 15, WorldDepth::Eight));
    assert(!validWorld(storage, 4, 4, -16, WorldDepth::Eight));
    assert(!validWorld(storage, 1, 2, (std::numeric_limits<std::ptrdiff_t>::max)(), WorldDepth::Eight));
    assert(!validWorld(storage, 1, 1, 16, static_cast<WorldDepth>(99)));

    std::vector<Pixel> picture(1, {0.25,0.5,0.75,1});
    mustReject([&] { worldToPixels(storage, 2, 2, 7, WorldDepth::Eight, picture); });
    assert(picture.size() == 1 && picture[0].a == 1);
    std::memset(storage, 0x5A, sizeof storage);
    mustReject([&] { pixelsToWorld(picture, storage, 2, 2, 8, WorldDepth::Eight); });
    for (auto byte : storage) assert(byte == 0x5A);

    // Unaligned start and stride; verify 16-bit and float component packing.
    for (auto depth : {WorldDepth::Sixteen, WorldDepth::Float}) {
        const auto stride = static_cast<std::ptrdiff_t>(bytesPerPixel(depth) + 1);
        std::vector<Pixel> input{{0.25,0.5,0.75,1},{0,0,0,0}};
        std::memset(storage, 0x5A, sizeof storage);
        pixelsToWorld(input, storage + 1, 1, 2, stride, depth);
        assert(storage[0] == 0x5A && storage[1 + stride - 1] == 0x5A);
        assert(storage[1 + stride * 2 - 1] == 0x5A);
        std::vector<Pixel> output;
        worldToPixels(storage + 1, 1, 2, stride, depth, output);
        assert(output[0].r == input[0].r && output[0].g == input[0].g &&
               output[0].b == input[0].b && output[0].a == input[0].a);
        assert(output[1].a == 0);
    }

    picture[0] = {std::numeric_limits<double>::quiet_NaN(),
                  std::numeric_limits<double>::infinity(),
                  -std::numeric_limits<double>::infinity(), 1};
    pixelsToWorld(picture, storage, 1, 1, 4, WorldDepth::Eight);
    assert(storage[0] == 255 && storage[1] == 0 && storage[2] == 255 && storage[3] == 0);

    std::vector<Pixel> source{{1,0,0,1},{0,1,0,1},{0,0,1,1},{1,1,1,1}};
    std::vector<Pixel> destination;
    identityPixels(source,2,2,destination,3,3);
    assert(destination.size() == 9 && destination[0].r == 1 && destination[1].g == 1);
    assert(destination[3].b == 1 && destination[4].b == 1 && destination[4].a == 1);
    for (auto i : {2,5,6,7,8}) assert(destination[i].a == 0);
    identityPixels(source,2,2,destination,1,2);
    assert(destination.size() == 2 && destination[0].r == 1 && destination[1].b == 1);
    mustReject([&] { identityPixels(source,2,2,source,2,2); });
    mustReject([&] { identityPixels(source,3,3,destination,2,2); });
    std::puts("StateMotion host boundary: all validation, unaligned world and clipped identity checks PASS");
}
