#pragma once
#include "lease_verifier.hpp"
#include <string>
#include <string_view>
#include <optional>
#if defined(_WIN32)
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <winhttp.h>
#else
#include <curl/curl.h>
#endif
#if defined(__has_include)
#if __has_include("statemotion_license_api.hpp")
#include "statemotion_license_api.hpp"
#endif
#endif

namespace statemotion::licensing {
struct HttpReply { unsigned status=0; std::string body; };
constexpr std::size_t MaxReplyBytes=8192;
inline bool keyValid(std::string_view key) {
    return key.size()==47 && key.substr(0,4)=="SM1-" &&
      std::all_of(key.begin()+4,key.end(),[](char c){return sextet(c)>=0;});
}
inline bool activationTokenValid(std::string_view token) {
    return token.size()==48 && token.substr(0,5)=="SMA1-" &&
      std::all_of(token.begin()+5,token.end(),[](char c){return sextet(c)>=0;});
}
inline bool endpointValid(std::string_view endpoint) {
    return endpoint=="/v1/activate" || endpoint=="/v1/trial" ||
        endpoint=="/v1/renew" || endpoint=="/v1/deactivate";
}
inline bool apiBaseValid(std::string_view base,bool dev=false) {
    // Fixed configured origin only (no path, query, credentials, fragments, or redirects).
    std::string_view authority;
    if(base.substr(0,8)=="https://") authority=base.substr(8);
#if !defined(_WIN32)
    else if(dev && base.substr(0,17)=="http://127.0.0.1:") {
        const auto p=base.substr(17);
        std::int64_t port=0;
        return parseTime(p,port) && port<=65535;
    }
#else
    (void)dev;
#endif
    else return false;
    if(authority.empty() || authority.size()>253 || authority.front()=='.' ||
       authority.back()=='.' || authority.find("..")!=std::string_view::npos) return false;
    // Commercial endpoint uses default HTTPS port (443), hostname or numeric IPv4.
    for(char c:authority) if(!(c=='.'||c=='-'||(c>='a'&&c<='z')||(c>='A'&&c<='Z')||(c>='0'&&c<='9'))) return false;
    return authority.find('.')!=std::string_view::npos;
}
inline std::string configuredApiBase() {
#if defined(STATEMOTION_LICENSE_API_BASE)
    return STATEMOTION_LICENSE_API_BASE;
#else
    return {};
#endif
}
#if defined(_WIN32)
class InternetHandle {
public:
    explicit InternetHandle(HINTERNET h=nullptr):h_(h){}
    ~InternetHandle(){if(h_)WinHttpCloseHandle(h_);}
    InternetHandle(const InternetHandle&)=delete;
    InternetHandle& operator=(const InternetHandle&)=delete;
    operator HINTERNET()const{return h_;}
private:HINTERNET h_;
};
inline HttpReply postJson(std::string_view base,std::string_view endpoint,const std::string& body,bool dev=false) {
    if(!apiBaseValid(base,dev)||!endpointValid(endpoint)||body.size()>4096)return {};
    const auto host=std::wstring(base.begin()+8,base.end());
    const auto path=std::wstring(endpoint.begin(),endpoint.end());
    InternetHandle session(WinHttpOpen(L"StateMotion License Utility/1",WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
        WINHTTP_NO_PROXY_NAME,WINHTTP_NO_PROXY_BYPASS,0));
    if(!session || !WinHttpSetTimeouts(session,5000,5000,5000,8000))return {};
    InternetHandle conn(WinHttpConnect(session,host.c_str(),INTERNET_DEFAULT_HTTPS_PORT,0));
    if(!conn)return {};
    InternetHandle req(WinHttpOpenRequest(conn,L"POST",path.c_str(),nullptr,WINHTTP_NO_REFERER,
        WINHTTP_DEFAULT_ACCEPT_TYPES,WINHTTP_FLAG_SECURE));
    if(!req)return {};
    DWORD redirect=WINHTTP_OPTION_REDIRECT_POLICY_NEVER;
    // Do not forward credentials to redirected or different origins.
    if(!WinHttpSetOption(req,WINHTTP_OPTION_REDIRECT_POLICY,&redirect,sizeof(redirect)))return {};
    constexpr auto headers=L"Content-Type: application/json\r\nAccept: application/json\r\n";
    DWORD size=static_cast<DWORD>(body.size());
    if(!WinHttpSendRequest(req,headers,static_cast<DWORD>(-1),
        const_cast<char*>(body.data()),size,size,0) || !WinHttpReceiveResponse(req,nullptr))return {};
    HttpReply reply;
    DWORD status=0,statusSize=sizeof(status);
    if(!WinHttpQueryHeaders(req,WINHTTP_QUERY_STATUS_CODE|WINHTTP_QUERY_FLAG_NUMBER,
        WINHTTP_HEADER_NAME_BY_INDEX,&status,&statusSize,WINHTTP_NO_HEADER_INDEX))return {};
    reply.status=status;
    char bytes[1024];DWORD received=0;
    do {
        if(!WinHttpReadData(req,bytes,sizeof(bytes),&received))return {};
        if(reply.body.size()+received>MaxReplyBytes)return {};
        reply.body.append(bytes,received);
    }while(received!=0);
    return reply;
}
#else
inline std::size_t receiveCurl(char* ptr,std::size_t size,std::size_t count,void* context) {
    auto& body=*static_cast<std::string*>(context);
    if(size==0 || count>MaxReplyBytes/size || body.size()+size*count>MaxReplyBytes)return 0;
    body.append(ptr,size*count);return size*count;
}
inline HttpReply postJson(std::string_view base,std::string_view endpoint,const std::string& body,bool dev=false) {
    if(!apiBaseValid(base,dev)||!endpointValid(endpoint)||body.size()>4096)return {};
    if(curl_global_init(CURL_GLOBAL_DEFAULT)!=CURLE_OK)return {};
    struct Cleanup {~Cleanup(){curl_global_cleanup();}} cleanup;
    std::unique_ptr<CURL,decltype(&curl_easy_cleanup)> curl(curl_easy_init(),curl_easy_cleanup);
    if(!curl)return {};
    curl_slist* raw=curl_slist_append(nullptr,"Content-Type: application/json");
    if(!raw)return {};
    std::unique_ptr<curl_slist,decltype(&curl_slist_free_all)> headers(raw,curl_slist_free_all);
    const auto url=std::string(base)+std::string(endpoint);
    HttpReply reply;
    const bool local=base.substr(0,7)=="http://";
    curl_easy_setopt(curl.get(),CURLOPT_URL,url.c_str());
    curl_easy_setopt(curl.get(),CURLOPT_HTTPHEADER,headers.get());
    curl_easy_setopt(curl.get(),CURLOPT_POSTFIELDS,body.c_str());
    curl_easy_setopt(curl.get(),CURLOPT_POSTFIELDSIZE,static_cast<long>(body.size()));
    curl_easy_setopt(curl.get(),CURLOPT_PROTOCOLS_STR,local?"http":"https");
    curl_easy_setopt(curl.get(),CURLOPT_FOLLOWLOCATION,0L);
    curl_easy_setopt(curl.get(),CURLOPT_SSL_VERIFYPEER,1L);
    curl_easy_setopt(curl.get(),CURLOPT_SSL_VERIFYHOST,2L);
    curl_easy_setopt(curl.get(),CURLOPT_CONNECTTIMEOUT_MS,5000L);
    curl_easy_setopt(curl.get(),CURLOPT_TIMEOUT_MS,13000L);
    if(local)curl_easy_setopt(curl.get(),CURLOPT_NOPROXY,"127.0.0.1");
    curl_easy_setopt(curl.get(),CURLOPT_WRITEFUNCTION,receiveCurl);
    curl_easy_setopt(curl.get(),CURLOPT_WRITEDATA,&reply.body);
    if(curl_easy_perform(curl.get())!=CURLE_OK)return {};
    long status=0;if(curl_easy_getinfo(curl.get(),CURLINFO_RESPONSE_CODE,&status)!=CURLE_OK)return {};
    reply.status=static_cast<unsigned>(status);
    return reply;
}
#endif

// Protocol replies use only canonical ASCII token strings and decimal seconds.
// This deliberately small parser accepts the precise flat object contract and
// rejects unknown/duplicate fields, nested values, escapes and trailing text.
class FlatReply {
public:
    explicit FlatReply(std::string_view value):s_(value){}
    bool next(char c){space();if(s_.empty()||s_[0]!=c)return false;s_.remove_prefix(1);return true;}
    bool quoted(std::string& out) {
        if(!next('"'))return false;
        auto end=s_.find('"');if(end==std::string_view::npos)return false;
        auto value=s_.substr(0,end);
        if(!std::all_of(value.begin(),value.end(),[](char c){return c>=32&&c<127&&c!='\\';}))return false;
        out=value;s_.remove_prefix(end+1);return true;
    }
    bool integer(std::int64_t& out) {
        space();std::size_t end=0;while(end<s_.size()&&s_[end]>='0'&&s_[end]<='9')++end;
        if(!parseTime(s_.substr(0,end),out))return false;
        s_.remove_prefix(end);return true;
    }
    bool literal(std::string_view v){space();if(s_.substr(0,v.size())!=v)return false;s_.remove_prefix(v.size());return true;}
    bool done(){space();return s_.empty();}
private:
    void space(){while(!s_.empty()&&(s_[0]==' '||s_[0]=='\r'||s_[0]=='\n'||s_[0]=='\t'))s_.remove_prefix(1);}
    std::string_view s_;
};
struct ActivationGrant {std::string activationToken,lease;std::int64_t expiresAt=0;};
inline std::optional<ActivationGrant> parseGrant(std::string_view body) {
    FlatReply p(body);ActivationGrant g;unsigned seen=0;
    if(!p.next('{'))return std::nullopt;
    for(int i=0;i<3;++i) {
        if(i>0&&!p.next(','))return std::nullopt;
        std::string key;if(!p.quoted(key)||!p.next(':'))return std::nullopt;
        if(key=="activationToken" && !(seen&1U)) {
            if(!p.quoted(g.activationToken)||!activationTokenValid(g.activationToken)) return std::nullopt;
            seen|=1U;
        } else if(key=="lease" && !(seen&2U)) {
            if(!p.quoted(g.lease)||g.lease.size()>1200||g.lease.substr(0,4)!="SM1.")return std::nullopt;
            seen|=2U;
        } else if(key=="expiresAt" && !(seen&4U)) {
            if(!p.integer(g.expiresAt))return std::nullopt;
            seen|=4U;
        } else return std::nullopt;
    }
    if(seen!=7 || !p.next('}') || !p.done())return std::nullopt;
    return g;
}
inline bool parseDeactivated(std::string_view body) {
    FlatReply p(body);std::string key;
    return p.next('{')&&p.quoted(key)&&key=="deactivated"&&p.next(':')&&p.literal("true")&&p.next('}')&&p.done();
}
} // namespace statemotion::licensing
