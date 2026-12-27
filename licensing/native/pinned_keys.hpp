#pragma once
#include "lease_verifier.hpp"
#if defined(STATEMOTION_COMMERCIAL_LICENSE)
#include "statemotion_release_pins.hpp"
#if !defined(STATEMOTION_LICENSE_KID) || !defined(STATEMOTION_LICENSE_PUBLIC_KEY_HEX)
#error "Commercial license builds require pinned release public key definitions"
#endif
#endif

namespace statemotion::licensing {
// Definitions supplied to both the activation utility and commercial effect by
// release build configuration. No development/default signing key is trusted.
// Only the public Ed25519 key is embedded; the server private key stays off-device.
inline std::vector<Key> pinnedReleaseKeys() {
#if defined(STATEMOTION_LICENSE_KID) && defined(STATEMOTION_LICENSE_PUBLIC_KEY_HEX)
    constexpr std::string_view id=STATEMOTION_LICENSE_KID;
    constexpr std::string_view hex=STATEMOTION_LICENSE_PUBLIC_KEY_HEX;
    static_assert(id.size()>0 && id.size()<=32 && hex.size()==64,
        "Supply one release key ID and a 32-byte Ed25519 public key encoded as 64 lowercase hex characters");
    if(!keyIdValid(id) || !std::all_of(hex.begin(),hex.end(),lowerHex)) return {};
    auto val=[](char c){return static_cast<unsigned>(c<='9'?c-'0':c-'a'+10);};
    Key k; k.id=id;
    for(std::size_t i=0;i<32;++i) k.bytes[i]=static_cast<unsigned char>((val(hex[i*2])<<4U)|val(hex[i*2+1]));
    return {k};
#else
    return {};
#endif
}
} // namespace statemotion::licensing
