// Linux test-only driver for exactly the same panelCommand used by the
// production Hybrid addon. No alternate production entitlement path.
#if defined(_WIN32)
#error This fixture is Linux-only.
#endif
#include "panel_bridge.hpp"
#include <iostream>
using namespace statemotion::licensing;
int main(int argc,char** argv) {
    if(argc<2||argc>3)return 1;
    umask(0077);
    if(argc==3) {
        if(std::string_view(argv[2])!="render-gate")return 1;
        const auto gate=loadInstalledGate(argv[1],pinnedReleaseKeys());
        std::cout<<(gate->decision()==Entitlement::Licensed?"licensed":gate->decision()==Entitlement::Trial?"trial":"watermark")<<'\n';
        return 0;
    }
    std::array<char,MaxPanelRequest+1> buffer{};
    std::cin.read(buffer.data(),static_cast<std::streamsize>(buffer.size()));
    const auto n=static_cast<std::size_t>(std::cin.gcount());
    std::cout<<panelCommand(argv[1],pinnedReleaseKeys(),std::string_view(buffer.data(),n))<<'\n';
    return 0;
}
