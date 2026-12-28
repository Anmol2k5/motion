#pragma once
// Adobe SDK-only format negotiation and world label discovery. The renderer
// itself knows nothing about host suites. Premiere can choose differing
// input/output worlds; neither bit depth nor alpha/order follows row padding.
#include "PrSDKPixelFormat.h"
#include "AE_Effect.h"
#include "AE_EffectCBSuites.h"
#include "PrSDKAESupport.h"
#include "statemotion_world_pixels.hpp"
#include <cstdint>

namespace statemotion::hostformat {
using world::WorldDepth;
using world::WorldLayout;
using world::AlphaEncoding;
using world::ChannelOrder;

inline bool isPremiere(const PF_InData* data) noexcept {
    return data&&data->appl_id=='PrMr'; // documented SDK Premiere app ID
}

inline bool hasSuiteCallbacks(const PF_InData* data) noexcept {
    return data&&data->pica_basicP&&data->pica_basicP->AcquireSuite&&data->pica_basicP->ReleaseSuite;
}

// Register only verified-format RGB8 paths; ARGB8 is documented implicit
// compatibility fallback. Never advertise YUV, opaque output or HDR here.
inline PF_Err registerPremiereFormats(PF_InData* data) noexcept {
    if(!isPremiere(data))return PF_Err_NONE;
    if(!hasSuiteCallbacks(data))return PF_Err_INVALID_CALLBACK;
    const void* raw=nullptr;
    auto* basic=data->pica_basicP;
    if(basic->AcquireSuite(kPFPixelFormatSuite,kPFPixelFormatSuiteVersion1,&raw)!=0)
        return PF_Err_INVALID_CALLBACK;
    auto* suite=static_cast<const PF_PixelFormatSuite1*>(raw);
    PF_Err result=PF_Err_INVALID_CALLBACK;
    if(suite&&suite->ClearSupportedPixelFormats&&suite->AddSupportedPixelFormat){
        result=suite->ClearSupportedPixelFormats(data->effect_ref);
        if(result==PF_Err_NONE){
            result=suite->AddSupportedPixelFormat(data->effect_ref,PrPixelFormat_BGRA_4444_8u);
        }
    }
    const auto release=basic->ReleaseSuite(kPFPixelFormatSuite,kPFPixelFormatSuiteVersion1);
    if(result==PF_Err_NONE&&release!=0)return PF_Err_INVALID_CALLBACK;
    return result;
}

// Premiere native BGRA label denotes straight alpha; default AE-style ARGB
// compatibility world is premultiplied. Do not infer PF_EffectWorld row
// orientation from a PPix format label: preserve host-delivered row order
// (including signed stride). Actual native Y direction remains a host gate.
// BGRX has implicit opaque alpha (the stored X component may be garbage).
// Unverified additional SDK labels are deliberately rejected.
inline bool decodeLabel(std::uint32_t f,bool premiere,WorldLayout& layout) noexcept {
    if(f==PF_PixelFormat_ARGB32){layout={WorldDepth::Eight};return true;}
    if(!premiere){
        if(f==PF_PixelFormat_ARGB64){layout={WorldDepth::Sixteen};return true;}
        if(f==PF_PixelFormat_ARGB128){layout={WorldDepth::Float};return true;}
        return false;
    }
    // This Premiere candidate advertises only RGB8. Do not claim or process
    // unverified high-depth Premiere worlds; explicit rejection is safer
    // than silently converting with assumptions about host alpha/origin.

    if(f==PF_PixelFormat_BGRA32){layout={WorldDepth::Eight,ChannelOrder::BGRA,AlphaEncoding::Straight,false};return true;}
    if(f==PrPixelFormat_BGRX_4444_8u){layout={WorldDepth::Eight,ChannelOrder::BGRA,AlphaEncoding::Opaque,false};return true;}
    return false; // do not reinterpret YUV, RGBX output, compressed or unknown
}

struct FormatResult { WorldLayout layout{}; std::uint32_t label=0; bool supported=false,queried=false; };
inline FormatResult query(PF_InData* data,PF_EffectWorld* image) noexcept {
    FormatResult out;const bool premiere=isPremiere(data);
    if(hasSuiteCallbacks(data)){
        auto* basic=data->pica_basicP;
        if(premiere){
            const void* raw=nullptr;
            if(basic->AcquireSuite(kPFPixelFormatSuite,kPFPixelFormatSuiteVersion1,&raw)==0){
                const auto* suite=static_cast<const PF_PixelFormatSuite1*>(raw);
                PrPixelFormat fmt=static_cast<PrPixelFormat>(PF_PixelFormat_INVALID);
                const PF_Err err=(suite&&suite->GetPixelFormat)?suite->GetPixelFormat(image,&fmt):PF_Err_INVALID_CALLBACK;
                const auto release=basic->ReleaseSuite(kPFPixelFormatSuite,kPFPixelFormatSuiteVersion1);
                if(err==PF_Err_NONE&&release==0){out.queried=true;out.label=static_cast<std::uint32_t>(fmt);}
            }
        }
        if(!out.queried){
            const void* raw=nullptr;
            if(basic->AcquireSuite(kPFWorldSuite,kPFWorldSuiteVersion2,&raw)==0){
                const auto* suite=static_cast<const PF_WorldSuite2*>(raw);
                PF_PixelFormat fmt=PF_PixelFormat_INVALID;
                const PF_Err err=(suite&&suite->PF_GetPixelFormat)?suite->PF_GetPixelFormat(image,&fmt):PF_Err_INVALID_CALLBACK;
                const auto release=basic->ReleaseSuite(kPFWorldSuite,kPFWorldSuiteVersion2);
                if(err==PF_Err_NONE&&release==0){out.queried=true;out.label=static_cast<std::uint32_t>(fmt);}
            }
        }
    }
    if(out.queried){out.supported=decodeLabel(out.label,premiere,out.layout);return out;}
    // Only legacy AE worlds have the documented depth-flag fallback.
    // Premiere native formats require an explicit successful query.
    if(premiere)return out;
    out.layout={PF_WORLD_IS_DEEP(image)?WorldDepth::Sixteen:WorldDepth::Eight};
    out.supported=true;return out;
}
} // namespace statemotion::hostformat
