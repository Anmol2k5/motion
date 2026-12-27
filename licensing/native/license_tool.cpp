#include "installed_license.hpp"
#include "activation_client.hpp"
#include <openssl/crypto.h>
#include <iostream>
#if !defined(_WIN32)
#include <termios.h>
#endif
using namespace statemotion::licensing;

static const char* stateName(Entitlement e) {
    switch(e) {case Entitlement::Licensed:return "licensed";case Entitlement::Trial:return "trial";default:return "watermark";}
}
static void wipe(std::string& s) {
    if(!s.empty())OPENSSL_cleanse(s.data(),s.size());
}
static bool inputKey(std::string& key) {
    std::cerr<<"License key: ";
#if defined(_WIN32)
    HANDLE input=GetStdHandle(STD_INPUT_HANDLE);DWORD mode=0;
    const bool console=GetConsoleMode(input,&mode)!=0;
    if(console&&!SetConsoleMode(input,mode&~ENABLE_ECHO_INPUT))return false;
    const bool ok=static_cast<bool>(std::getline(std::cin,key));
    if(console){SetConsoleMode(input,mode);std::cerr<<'\n';}
#else
    termios old{},hidden{};
    const bool console=isatty(STDIN_FILENO)!=0;
    if(console) {
        if(tcgetattr(STDIN_FILENO,&old)!=0)return false;
        hidden=old;hidden.c_lflag&=~ECHO;
        if(tcsetattr(STDIN_FILENO,TCSANOW,&hidden)!=0)return false;
    }
    const bool ok=static_cast<bool>(std::getline(std::cin,key));
    if(console){tcsetattr(STDIN_FILENO,TCSANOW,&old);std::cerr<<'\n';}
#endif
    return ok && keyValid(key);
}
struct SecretString {
    std::string value;
    ~SecretString(){wipe(value);}
};
static int run(int argc,char** argv) {
    auto dir=windowsStoreDir();auto base=configuredApiBase();bool dev=false;
    int index=1;
#if !defined(_WIN32)
    // Linux CLI proves actual protocol/file lifecycle only, not DPAPI or Adobe.
    if(argc>=3 && std::string_view(argv[1])=="--dev-state-dir") {
        dir=fs::absolute(argv[2]);index=3;dev=true;
        if(argc>index+1 && std::string_view(argv[index])=="--dev-api-base") {
            base=argv[index+1];index+=2;
        }
    }
#endif
    if(!dir || argc<=index) return 2;
    const std::string_view cmd=argv[index++];
    if((cmd=="install" && argc!=index+1) || (cmd!="install" && argc!=index)) return 2;
    StoreLock lock(*dir);if(!lock)return 3;
    Installation state;
    const auto loaded=readState(*dir,state);
    if(loaded==LoadResult::Invalid) {std::cerr<<"Installation state invalid; contact support.\n";return 4;}
    if(loaded==LoadResult::Missing) {
        if(cmd!="device-id" && cmd!="activate" && cmd!="trial") {std::cerr<<"Run device-id first.\n"; return 4;}
        state.deviceId=randomDeviceId();state.highWater=wallSeconds();
        if(state.deviceId.empty() || !writeState(*dir,state)) return 3;
    }
    if(cmd=="device-id") {std::cout<<state.deviceId<<'\n';return 0;}
    const auto now=std::max(wallSeconds(),state.highWater);
    if(cmd=="clear") {
        state.lease.clear();wipe(state.activationToken);state.activationToken.clear();state.highWater=now;
        if(!writeState(*dir,state))return 3;
        std::cout<<"cleared-locally (server seat not released)\n";return 0;
    }
    const auto keys=pinnedReleaseKeys();
    if(keys.empty()) {std::cerr<<"No release public key pinned.\n";return 5;}
    if(cmd=="install") {
        std::error_code ec;
        const auto fileSize=fs::file_size(argv[index],ec);
        if(ec || fileSize==0 || fileSize>1202) return 2;
        std::string token(static_cast<std::size_t>(fileSize),'\0');
        std::ifstream in(argv[index],std::ios::binary);if(!in.read(token.data(),static_cast<std::streamsize>(fileSize)) || in.peek()!=std::char_traits<char>::eof())return 2;
        if(!token.empty() && token.back()=='\n') token.pop_back();
        if(!token.empty() && token.back()=='\r') token.pop_back();
        const auto checked=verifyLease(token,state.deviceId,keys,now,now);
        if(!checked){std::cerr<<"Signed lease invalid, wrong device, or expired.\n";return 5;}
        // An imported lease carries no activation token. Do not retain an old
        // token if it belongs to another activation.
        const auto previous=verifyLease(state.lease,state.deviceId,keys,now,now);
        if(!previous || previous.claims.activationId!=checked.claims.activationId) {
            wipe(state.activationToken);state.activationToken.clear();
        }
        state.lease=std::move(token);state.highWater=now;
        if(!writeState(*dir,state))return 3;
        std::cout<<stateName(checked.claims.entitlement)<<'\n';return 0;
    }
    if(cmd=="inspect") {
        const auto verified=verifyLease(state.lease,state.deviceId,keys,now,now);
        state.highWater=now;if(!writeState(*dir,state))return 3;
        std::cout<<stateName(verified?verified.claims.entitlement:Entitlement::Watermark)<<'\n';return 0;
    }
    if(cmd!="activate" && cmd!="trial" && cmd!="renew" && cmd!="deactivate")return 2;
    if(!apiBaseValid(base,dev)) {
        std::cerr<<"No valid configured licensing API endpoint.\n";return 7;
    }
    SecretString body;
    body.value="{\"deviceId\":\""+state.deviceId+"\"";
    if(cmd=="activate") {
        SecretString key;if(!inputKey(key.value)){std::cerr<<"Invalid key format.\n";return 2;}
        body.value+=",\"licenseKey\":\""+key.value+"\"";
    } else if(cmd=="renew" || cmd=="deactivate") {
        if(!activationTokenValid(state.activationToken)){std::cerr<<"No saved activation token. Activate online or contact support.\n";return 4;}
        body.value+=",\"activationToken\":\""+state.activationToken+"\"";
    }
    body.value+='}';
    const auto reply=postJson(base,"/v1/"+std::string(cmd),body.value,dev);
    if(reply.status!=200) {
        // A known server denial retires the old grant. An unavailable network
        // never destroys a still-valid offline lease or silently grants access.
        if(cmd=="renew" && (reply.status==401||reply.status==403||reply.status==410)) {
            state.lease.clear();state.highWater=now;
            if(!writeState(*dir,state))return 3;
        }
        std::cerr<<"License request failed (HTTP "<<reply.status<<").\n";return 7;
    }
    if(cmd=="deactivate") {
        if(!parseDeactivated(reply.body))return 5;
        state.lease.clear();wipe(state.activationToken);state.activationToken.clear();
        state.highWater=std::max(wallSeconds(),now);
        if(!writeState(*dir,state))return 3;
        std::cout<<"deactivated\n";return 0;
    }
    const auto grant=parseGrant(reply.body);
    if(!grant)return 5;
    const auto after=std::max(wallSeconds(),now);
    const auto checked=verifyLease(grant->lease,state.deviceId,keys,after,after);
    if(!checked || checked.claims.expiresAt!=grant->expiresAt ||
       (cmd=="trial"&&checked.claims.entitlement!=Entitlement::Trial) ||
       (cmd=="activate"&&checked.claims.entitlement!=Entitlement::Licensed) ||
       (cmd=="renew"&&grant->activationToken!=state.activationToken)) {
        std::cerr<<"Server returned a lease that failed independent verification.\n";return 5;
    }
    state.lease=grant->lease;state.activationToken=grant->activationToken;state.highWater=after;
    if(!writeState(*dir,state))return 3;
    std::cout<<stateName(checked.claims.entitlement)<<'\n';return 0;
}
int main(int argc,char** argv) {
    try {
#if !defined(_WIN32)
        umask(0077);
#endif
        return run(argc,argv);
    } catch(...) {std::cerr<<"License utility failed.\n";return 6;}
}
