#include "installed_license.hpp"
#include <cassert>
#include <fstream>
#include <iostream>
using namespace statemotion::licensing;
static std::string read(const fs::path& p) {
    std::ifstream in(p,std::ios::binary); return {std::istreambuf_iterator<char>(in),{}};
}
int main(int argc,char** argv) {
    assert(argc==2);
    const fs::path dir=argv[1];
    const auto keys=pinnedReleaseKeys();
    assert(keys.size()==1);
    const auto device=read(dir/"device.txt");
    const auto other=std::string(64,'b');
    const auto token=read(dir/"paid.txt");
    const auto trial=read(dir/"trial.txt");
    std::int64_t now=0;
    assert(parseTime(read(dir/"now.txt"),now));
    auto v=verifyLease(token,device,keys,now);
    assert(v && v.claims.entitlement==Entitlement::Licensed);
    assert(verifyLease(trial,device,keys,now).claims.entitlement==Entitlement::Trial);
    assert(verifyLease(token,other,keys,now).error==LeaseError::WrongDevice);
    assert(verifyLease(token,device,keys,v.claims.expiresAt).error==LeaseError::Expired);
    assert(verifyLease(token,device,keys,now-301).error==LeaseError::Future);
    assert(verifyLease(token,device,keys,now-600,v.claims.expiresAt).error==LeaseError::Expired);
    auto changed=token; auto dot=changed.rfind('.'); assert(dot!=std::string::npos);
    changed[dot+3]=changed[dot+3]=='Q'?'R':'Q';
    assert(!verifyLease(changed,device,keys,now));
    assert(!verifyLease(token+"=",device,keys,now));
    auto badKeys=keys;badKeys[0].bytes[0]^=0x80;
    assert(!verifyLease(token,device,badKeys,now));
    auto doubleKeys=keys;doubleKeys.push_back(keys[0]);
    assert(!verifyLease(token,device,doubleKeys,now));
    assert(!verifyLease(read(dir/"signed-malformed.txt"),device,keys,now));
    assert(!verifyLease(read(dir/"signed-overlong.txt"),device,keys,now));
    assert(!verifyLease(token,device,{},now));
    LeaseGate gate(0,now);
    assert(gate.decision(now)==Entitlement::Watermark);
    assert(gate.install(trial,device,keys,now));
    assert(gate.decision(now)==Entitlement::Trial);
    assert(gate.install(token,device,keys,now));
    assert(gate.decision(now)==Entitlement::Licensed);
    assert(gate.decision(v.claims.expiresAt)==Entitlement::Watermark);
    assert(gate.decision(now)==Entitlement::Watermark); // clock rollback can't resurrect
    assert(!gate.install(token,device,keys,now));
    assert(gate.decision(now)==Entitlement::Watermark);
    LeaseGate gate2(0,now);
    assert(gate2.install(token,device,keys,now));
    gate2.clear();
    assert(gate2.decision(now)==Entitlement::Watermark);
    // The host load path is the same local state -> cryptographic verifier -> cache as
    // the Windows effect, but this Linux fixture does not test Windows DPAPI/Adobe.
    auto installed=loadInstalledGate(dir/"installation",keys,now);
    assert(installed->decision(now)==Entitlement::Licensed);
    std::cout<<"Native signed lease, cache, malformed input, pin, device, expiry and rollback checks passed\n";
}
