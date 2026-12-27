#pragma once

#include "statemotion_watermark.hpp"

// Development builds remain explicitly ungated; they are not commercial
// candidates. A commercial build cannot compile without release-owned public
// key pins and a supported native storage implementation.
#if defined(STATEMOTION_COMMERCIAL_LICENSE)
#if !defined(_WIN32)
#error StateMotion commercial activation storage is currently Windows-only.
#endif
#include <statemotion_release_pins.hpp>
#if !defined(STATEMOTION_LICENSE_KID) || !defined(STATEMOTION_LICENSE_PUBLIC_KEY_HEX)
#error Supply authentic release signing public-key pins; never a private key.
#endif
#include "../../../licensing/native/installed_license.hpp"
#include <atomic>
#include <memory>
#endif

namespace statemotion::licensing {

#if defined(STATEMOTION_COMMERCIAL_LICENSE)
inline std::shared_ptr<LeaseGate>& releaseGate() {
    static std::shared_ptr<LeaseGate> gate;
    return gate;
}
inline void initializeCommercialGate() noexcept {
    try {
        std::shared_ptr<LeaseGate> gate=loadWindowsReleaseGate();
        std::atomic_store(&releaseGate(),std::move(gate));
    } catch (...) {
        // Invalid, inaccessible or missing state is unlicensed, not a crash.
        std::atomic_store(&releaseGate(),std::shared_ptr<LeaseGate>{});
    }
}
inline void clearCommercialGate() noexcept {
    const auto gate=std::atomic_exchange(&releaseGate(),std::shared_ptr<LeaseGate>{});
    if (gate) {
        try { persistWindowsReleaseHighWater(*gate); }
        catch (...) {} // do not throw through the host teardown callback
    }
}
inline bool commercialAllowsCleanPixels() noexcept {
    const auto gate=std::atomic_load(&releaseGate());
    try { return gate && gate->decision()!=Entitlement::Watermark; }
    catch (...) { return false; }
}
#else
inline void initializeCommercialGate() noexcept {}
inline void clearCommercialGate() noexcept {}
inline bool commercialAllowsCleanPixels() noexcept { return true; } // development only
#endif

// Single output boundary shared by both rendering backends and the identity
// fallback. The commercial runtime consults only the cached grant and clock;
// no I/O, DPAPI, network, or signature verification occurs during rendering.
inline void enforceRenderEntitlement(std::vector<Pixel>& pixels,int w,int h) {
    if (!commercialAllowsCleanPixels()) applyUnlicensedWatermark(pixels,w,h);
}

} // namespace statemotion::licensing
