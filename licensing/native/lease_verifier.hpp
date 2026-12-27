#pragma once
#include <algorithm>
#include <array>
#include <charconv>
#include <chrono>
#include <cstdint>
#include <memory>
#include <mutex>
#include <string>
#include <string_view>
#include <vector>
#include <openssl/evp.h>

namespace statemotion::licensing {
constexpr std::int64_t MaxLeaseSeconds = 30 * 86400;
constexpr std::int64_t MaxTimestamp = 253402300799LL;
enum class Entitlement { Watermark, Licensed, Trial };
enum class LeaseError { None, Invalid, WrongDevice, Future, Expired };
struct Key { std::string id; std::array<unsigned char, 32> bytes; };
struct Claims {
    std::string keyId, licenseId, activationId, deviceId;
    Entitlement entitlement = Entitlement::Watermark;
    std::int64_t issuedAt = 0, expiresAt = 0;
};
struct Verification {
    LeaseError error = LeaseError::Invalid;
    Claims claims{};
    explicit operator bool() const { return error == LeaseError::None; }
};

inline bool lowerHex(char c) { return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'); }
inline bool deviceIdValid(std::string_view s) {
    return s.size() == 64 && std::all_of(s.begin(), s.end(), lowerHex);
}
inline bool uuidValid(std::string_view s) {
    if (s.size() != 36 || s[14] != '4' ||
        !(s[19]=='8' || s[19]=='9' || s[19]=='a' || s[19]=='b')) return false;
    for (std::size_t i=0;i<s.size();++i) {
        if (i==8 || i==13 || i==18 || i==23) { if (s[i]!='-') return false; }
        else if (!lowerHex(s[i])) return false;
    }
    return true;
}
inline int sextet(char c) {
    if (c >= 'A' && c <= 'Z') return c-'A';
    if (c >= 'a' && c <= 'z') return c-'a'+26;
    if (c >= '0' && c <= '9') return c-'0'+52;
    if (c=='-') return 62;
    if (c=='_') return 63;
    return -1;
}
// Canonical unpadded base64url with strict alphabet and zero tail bits.
inline bool decode64(std::string_view s, std::vector<unsigned char>& out, std::size_t max) {
    if (s.empty() || s.size() > max || s.size()%4==1) return false;
    out.clear(); out.reserve(s.size()*3/4);
    unsigned acc=0, bits=0;
    for (char c:s) {
        int v=sextet(c); if(v<0) return false;
        acc=(acc<<6U)|static_cast<unsigned>(v); bits+=6U;
        if(bits>=8U) { bits-=8U; out.push_back(static_cast<unsigned char>((acc>>bits)&0xffU)); }
        acc &= (1U<<bits)-1U;
    }
    return acc==0;
}
inline bool keyIdValid(std::string_view id) {
    return !id.empty() && id.size()<=32 &&
        std::all_of(id.begin(),id.end(),[](char c){return sextet(c)>=0;});
}
inline bool parseTime(std::string_view s, std::int64_t& out, bool zeroAllowed=false) {
    if (s.empty() || s.size()>12 || (s.size()>1 && s[0]=='0') ||
        !std::all_of(s.begin(),s.end(),[](char c){return c>='0' && c<='9';})) return false;
    auto r=std::from_chars(s.data(),s.data()+s.size(),out);
    return r.ec==std::errc{} && r.ptr==s.data()+s.size() &&
        out>=(zeroAllowed?0:1) && out<=MaxTimestamp;
}
inline bool parseClaims(const std::vector<unsigned char>& bytes, Claims& c) {
    if (bytes.empty() || bytes.size()>512 ||
        std::any_of(bytes.begin(),bytes.end(),[](unsigned char b){ return b>127; })) return false;
    std::string_view s(reinterpret_cast<const char*>(bytes.data()),bytes.size());
    std::array<std::string_view,8> f{};
    for(auto& field:f) {
        auto j=s.find('\n'); if(j==std::string_view::npos) return false;
        field=s.substr(0,j); s.remove_prefix(j+1);
    }
    if(!s.empty() || f[0]!="statemotion-lease-v1" || !keyIdValid(f[1]) ||
       !uuidValid(f[2]) || !uuidValid(f[3]) || !deviceIdValid(f[4]) ||
       (f[5]!="paid" && f[5]!="trial") ||
       !parseTime(f[6],c.issuedAt) || !parseTime(f[7],c.expiresAt) ||
       c.expiresAt<=c.issuedAt || c.expiresAt-c.issuedAt>MaxLeaseSeconds) return false;
    c.keyId=f[1]; c.licenseId=f[2]; c.activationId=f[3]; c.deviceId=f[4];
    c.entitlement=f[5]=="paid"?Entitlement::Licensed:Entitlement::Trial;
    return true;
}
inline Verification verifyLease(std::string_view token, std::string_view deviceId,
    const std::vector<Key>& keys, std::int64_t now, std::int64_t highWater=0) {
    if (token.size()>1200 || token.substr(0,4)!="SM1." || token.size()<6 ||
        !deviceIdValid(deviceId) || now<0 || now>MaxTimestamp ||
        highWater<0 || highWater>MaxTimestamp) return {};
    token.remove_prefix(4);
    auto dot=token.find('.'); if(dot==std::string_view::npos) return {};
    std::vector<unsigned char> payload,sig;
    if(!decode64(token.substr(0,dot),payload,684) ||
       !decode64(token.substr(dot+1),sig,86) || sig.size()!=64) return {};
    Claims c;
    if(!parseClaims(payload,c)) return {};
    const Key* found=nullptr;
    for(const auto& key:keys) if(key.id==c.keyId) {
        if(found) return {}; // duplicate pin IDs are ambiguous
        found=&key;
    }
    if(!found) return {};
    std::unique_ptr<EVP_PKEY,decltype(&EVP_PKEY_free)> pub(
        EVP_PKEY_new_raw_public_key(EVP_PKEY_ED25519,nullptr,found->bytes.data(),found->bytes.size()),EVP_PKEY_free);
    std::unique_ptr<EVP_MD_CTX,decltype(&EVP_MD_CTX_free)> ctx(EVP_MD_CTX_new(),EVP_MD_CTX_free);
    if(!pub || !ctx || EVP_DigestVerifyInit(ctx.get(),nullptr,nullptr,nullptr,pub.get())!=1 ||
       EVP_DigestVerify(ctx.get(),sig.data(),sig.size(),payload.data(),payload.size())!=1) return {};
    if(c.deviceId!=deviceId) return {LeaseError::WrongDevice,{}};
    const auto effective=std::max(now,highWater);
    if(c.issuedAt>effective+300) return {LeaseError::Future,{}};
    if(effective>=c.expiresAt) return {LeaseError::Expired,{}};
    return {LeaseError::None,std::move(c)};
}

inline std::int64_t wallSeconds() {
    return std::chrono::duration_cast<std::chrono::seconds>(
        std::chrono::system_clock::now().time_since_epoch()).count();
}

// Initialize/load outside frame rendering. Crypto only runs during explicit
// installation/load; each subsequent render uses an immutable logical grant,
// protected by a short mutex and wall + monotonic expiry checks, never I/O.
class LeaseGate {
public:
    explicit LeaseGate(std::int64_t highWater=0, std::int64_t wall=wallSeconds())
      : effective_(std::clamp(std::max(highWater,wall),std::int64_t{0},MaxTimestamp)),
        steady_(std::chrono::steady_clock::now()) {}
    Verification install(std::string_view token, std::string_view deviceId, const std::vector<Key>& keys,
        std::int64_t wall=wallSeconds()) {
        std::lock_guard<std::mutex> l(mutex_);
        const auto now=advance(wall);
        auto v=verifyLease(token,deviceId,keys,now,now);
        if(v) claims_=v.claims;
        else claims_={}; // fail closed if current installation cannot be verified
        return v;
    }
    Entitlement decision(std::int64_t wall=wallSeconds()) {
        std::lock_guard<std::mutex> l(mutex_);
        const auto now=advance(wall);
        return now<claims_.expiresAt?claims_.entitlement:Entitlement::Watermark;
    }
    std::int64_t highWater(std::int64_t wall=wallSeconds()) {
        std::lock_guard<std::mutex> l(mutex_); return advance(wall);
    }
    void clear() {
        std::lock_guard<std::mutex> l(mutex_); claims_={};
    }
private:
    std::int64_t advance(std::int64_t wall) {
        const auto current=std::chrono::steady_clock::now();
        const auto delta=std::chrono::duration_cast<std::chrono::seconds>(current-steady_).count();
        if(delta>0) {
            effective_=std::min(MaxTimestamp,effective_+std::min(delta,MaxTimestamp-effective_));
            steady_+=std::chrono::seconds(delta);
        }
        if(wall>effective_) { effective_=std::min(wall,MaxTimestamp); steady_=current; }
        return effective_;
    }
    std::mutex mutex_;
    std::int64_t effective_;
    std::chrono::steady_clock::time_point steady_;
    Claims claims_{};
};
} // namespace statemotion::licensing
