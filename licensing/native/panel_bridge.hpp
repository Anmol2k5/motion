#pragma once
#include "installed_license.hpp"
#include <openssl/crypto.h>

namespace statemotion::licensing {
// A narrow, versioned native bridge. No arbitrary paths, subprocesses, URLs,
// tokens or unsigned entitlement flags may be passed to the operating system.
// The caller owns a user-confirmed license interaction, and the render effect
// independently reads this same protected state at its next host lifecycle.
constexpr std::size_t MaxPanelRequest = 1400;
constexpr std::string_view PanelProtocol = "SM-PANEL1";
inline bool panelLeaseWire(std::string_view value) {
    return value.size()>=6 && value.size()<=1200 && value.substr(0,4)=="SM1." &&
        std::all_of(value.begin()+4,value.end(),[](char c){return c=='.'||sextet(c)>=0;});
}
inline std::string panelError(std::string_view code) {
    return "{\"ok\":false,\"code\":\""+std::string(code)+"\"}";
}
inline std::string panelOk() {return "{\"ok\":true}";}
struct PanelRequest {
    std::string_view action, device, lease;
};
inline std::optional<PanelRequest> parsePanelRequest(std::string_view request) {
    if(request.size()>MaxPanelRequest) return std::nullopt;
    std::array<std::string_view,4> parts{};
    for(auto& part:parts) {
        auto end=request.find('\n');
        if(end==std::string_view::npos)return std::nullopt;
        part=request.substr(0,end);request.remove_prefix(end+1);
    }
    if(!request.empty()||parts[0]!=PanelProtocol)return std::nullopt;
    PanelRequest p{parts[1],parts[2],parts[3]};
    if(p.action=="device-id") {
        if(!p.device.empty()||!p.lease.empty())return std::nullopt;
    } else if(p.action=="inspect"||p.action=="install"||p.action=="clear") {
        if(!deviceIdValid(p.device))return std::nullopt;
        if(p.action=="install"&&!panelLeaseWire(p.lease))return std::nullopt;
        if(p.action=="inspect"&&!p.lease.empty()&&!panelLeaseWire(p.lease))return std::nullopt;
        if(p.action=="clear"&&!panelLeaseWire(p.lease))return std::nullopt;
    } else return std::nullopt;
    return p;
}
inline std::string panelCommand(const fs::path& store,const std::vector<Key>& pins,
    std::string_view request,std::int64_t wall=wallSeconds()) noexcept {
    try {
        const auto p=parsePanelRequest(request);
        if(!p)return panelError("Input");
        if(pins.empty()||wall<=0||wall>MaxTimestamp)return panelError("Unavailable");
        // fcntl locks in the Linux fixture are process-wide, so additionally
        // serialize all calls from one addon. Windows file locks protect other
        // processes (native effect and optional standalone CLI).
        static std::mutex mutex;
        std::lock_guard<std::mutex> l(mutex);
        StoreLock lock(store);
        Installation state;
        struct Cleanse {Installation& state; ~Cleanse(){if(!state.activationToken.empty())OPENSSL_cleanse(state.activationToken.data(),state.activationToken.size());}} wipe{state};
        if(!lock)return panelError("Storage");
        const auto loaded=readState(store,state);
        if(loaded==LoadResult::Invalid)return panelError("Storage");
        if(loaded==LoadResult::Missing) {
            if(p->action!="device-id")return panelError("Storage");
            state.deviceId=randomDeviceId();state.highWater=wall;
            if(state.deviceId.empty()||!writeState(store,state))return panelError("Storage");
        }
        if(p->action=="device-id")
            return "{\"ok\":true,\"deviceId\":\""+state.deviceId+"\"}";
        if(state.deviceId!=p->device)return panelError("Conflict");
        const auto now=std::max(wall,state.highWater);
        const auto current=verifyLease(state.lease,state.deviceId,pins,now,now);
        state.highWater=now;
        if(p->action=="inspect") {
            if(!writeState(store,state))return panelError("Storage");
            if(!current) {
                const char* status=state.lease.empty()?"inactive":
                    (current.error==LeaseError::Expired?"expired":"invalid");
                return "{\"ok\":true,\"status\":\""+std::string(status)+"\"}";
            }
            return "{\"ok\":true,\"status\":\"verified\",\"kind\":\""+
                std::string(current.claims.entitlement==Entitlement::Trial?"trial":"paid")+"\",\"expiresAt\":"+
                std::to_string(current.claims.expiresAt)+",\"matchesLease\":"+
                ((p->lease.empty()||p->lease==state.lease)?"true":"false")+"}";
        }
        if(p->action=="clear") {
            // An activation can have been replaced by the CLI or another host
            // since the panel retained its grant. Never clear a different
            // installation entitlement on behalf of a stale cached grant.
            if(!state.lease.empty()&&state.lease!=p->lease) {
                const auto expected=verifyLease(p->lease,state.deviceId,pins,now,now);
                if(!current||!expected||current.claims.activationId!=expected.claims.activationId)
                    return panelError("Conflict");
            }
            state.lease.clear();
            if(!state.activationToken.empty())OPENSSL_cleanse(state.activationToken.data(),state.activationToken.size());
            state.activationToken.clear();
            return writeState(store,state)?panelOk():panelError("Storage");
        }
        // Signature, trusted pin, installation ID and validity checked again
        // in native code. A compromised UI cannot mint unwatermarked pixels.
        const auto next=verifyLease(p->lease,state.deviceId,pins,now,now);
        if(!next)return panelError("Denied");
        if(current && current.claims.activationId==next.claims.activationId &&
            next.claims.issuedAt<current.claims.issuedAt)return panelError("Conflict");
        if(!current||current.claims.activationId!=next.claims.activationId) {
            if(!state.activationToken.empty())OPENSSL_cleanse(state.activationToken.data(),state.activationToken.size());
            state.activationToken.clear();
        }
        state.lease=p->lease;
        return writeState(store,state)?panelOk():panelError("Storage");
    } catch(...) {return panelError("Unavailable");}
}
} // namespace statemotion::licensing
