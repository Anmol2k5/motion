// Build only with the official Adobe UXP Hybrid Plugin SDK. This is a
// Windows-specific adapter, not a Node addon or a generic subprocess bridge.
#if !defined(_WIN32) || !defined(STATEMOTION_COMMERCIAL_LICENSE)
#error The commercial UXP bridge requires Windows protected storage and release pins.
#endif
#include "UxpAddon.h"
#include "UxpAddonShared.h"
#include "panel_bridge.hpp"
#include "activation_client.hpp"
using namespace statemotion::licensing;

namespace {
addon_value returnString(addon_env env,const std::string& text) {
    addon_value result=nullptr;
    if(UxpAddonApis.uxp_addon_create_string_utf8(env,text.data(),text.size(),&result)!=addon_ok) return nullptr;
    return result;
}
addon_value command(addon_env env,addon_callback_info info) {
    try {
        std::array<addon_value,2> args{};
        std::size_t argc=args.size();
        if(UxpAddonApis.uxp_addon_get_cb_info(env,info,&argc,args.data(),nullptr,nullptr)!=addon_ok||argc!=1)
            return returnString(env,panelError("Input"));
        std::size_t size=0;
        if(UxpAddonApis.uxp_addon_get_value_string_utf8(env,args[0],nullptr,0,&size)!=addon_ok||size>MaxPanelRequest)
            return returnString(env,panelError("Input"));
        std::array<char,MaxPanelRequest+1> input{};
        std::size_t written=0;
        if(UxpAddonApis.uxp_addon_get_value_string_utf8(env,args[0],input.data(),size+1,&written)!=addon_ok||written!=size)
            return returnString(env,panelError("Input"));
        const auto dir=windowsStoreDir();
        return returnString(env,dir?panelCommand(*dir,pinnedReleaseKeys(),std::string_view(input.data(),size)):panelError("Unavailable"));
    } catch(...) {return returnString(env,panelError("Unavailable"));}
}
addon_value publicOrigin(addon_env env,addon_callback_info) {
    try {
        const auto base=configuredApiBase();
        if(!apiBaseValid(base)||pinnedReleaseKeys().empty())return returnString(env,"");
        return returnString(env,base);
    } catch(...) {return returnString(env,"");}
}
addon_value init(addon_env env,addon_value exports,const addon_apis& apis) {
    addon_value fn=nullptr;
    if(apis.uxp_addon_create_function(env,nullptr,0,command,nullptr,&fn)!=addon_ok||
       apis.uxp_addon_set_named_property(env,exports,"panelLicenseCommand",fn)!=addon_ok||
       apis.uxp_addon_create_function(env,nullptr,0,publicOrigin,nullptr,&fn)!=addon_ok||
       apis.uxp_addon_set_named_property(env,exports,"licenseServiceOrigin",fn)!=addon_ok) {
        apis.uxp_addon_throw_error(env,nullptr,"StateMotion native license bridge initialization failed");
        return nullptr;
    }
    return exports;
}
void terminate(){}
}
UXP_ADDON_INIT(init)
UXP_ADDON_TERMINATE(terminate)
