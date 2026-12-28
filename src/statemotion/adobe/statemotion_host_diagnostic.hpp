#pragma once
// Optional development-only numeric diagnostics for isolated synthetic host
// QA. No media paths, pixels, thumbnails, credentials or customer files.
// Launch Premiere in a fresh process with STATEMOTION_HOST_DIAGNOSTICS=1,
// or explicitly compile development diagnostic AEX using that macro.
#if defined(_WIN32) && !defined(STATEMOTION_COMMERCIAL_LICENSE)
#include <windows.h>
#include <cstdio>
#include <cwchar>
#include <atomic>
#include <cstring>
#include <cstdint>
#include <cmath>
#include <vector>
#include "transform_render.h"
namespace statemotion::hostdiag {
inline bool enabled() noexcept {
#ifdef STATEMOTION_HOST_DIAGNOSTICS
    return true;
#else
    wchar_t value[2]={};
    return GetEnvironmentVariableW(L"STATEMOTION_HOST_DIAGNOSTICS",value,2)==1&&value[0]==L'1';
#endif
}
inline unsigned beginFrame() noexcept {
    if(!enabled())return 0;
    static std::atomic<unsigned> frames{0};
    unsigned n=frames.load(std::memory_order_relaxed);
    while(n<24){if(frames.compare_exchange_weak(n,n+1,std::memory_order_relaxed))return n+1;}
    return 0;
}
inline void append(const char* text) noexcept {
    wchar_t path[MAX_PATH]={};
    DWORD n=GetTempPathW(MAX_PATH,path);
    if(!n||n>=MAX_PATH-64)return;
    if(std::swprintf(path+n,MAX_PATH-n,L"StateMotion-host-diagnostic-%lu.log",GetCurrentProcessId())<0)return;
    HANDLE file=CreateFileW(path,FILE_APPEND_DATA,FILE_SHARE_READ|FILE_SHARE_WRITE,nullptr,OPEN_ALWAYS,FILE_ATTRIBUTE_NORMAL,nullptr);
    if(file==INVALID_HANDLE_VALUE)return;
    DWORD wrote=0;
    WriteFile(file,text,static_cast<DWORD>(std::strlen(text)),&wrote,nullptr);
    CloseHandle(file);
}
inline void line(unsigned id,const char* stage,std::uint32_t format,bool queried,bool supported,
                 int width,int height,long rowbytes,unsigned flags) noexcept {
    if(!id)return;
    char text[256];
    const int n=std::snprintf(text,sizeof text,"frame=%u stage=%s format=0x%08x queried=%d supported=%d width=%d height=%d rowbytes=%ld flags=%u\r\n",
        id,stage,static_cast<unsigned>(format),int(queried),int(supported),width,height,rowbytes,flags);
    if(n>0&&n<static_cast<int>(sizeof text))append(text);
}
inline void status(unsigned id,const char* stage,long code) noexcept {
    if(!id)return;
    char text[128];const int n=std::snprintf(text,sizeof text,"frame=%u stage=%s result=%ld\r\n",id,stage,code);
    if(n>0&&n<static_cast<int>(sizeof text))append(text);
}
inline void pixels(unsigned id,const char* stage,const std::vector<Pixel>& image) noexcept {
    if(!id)return;
    std::size_t nzAlpha=0,nzRgb=0,invalid=0;double maxAlpha=0;
    for(const auto& p:image){
        if(!std::isfinite(p.a)||!std::isfinite(p.r)||!std::isfinite(p.g)||!std::isfinite(p.b)){++invalid;continue;}
        if(p.a>0.0)++nzAlpha;
        if(p.r!=0.0||p.g!=0.0||p.b!=0.0)++nzRgb;
        if(p.a>maxAlpha)maxAlpha=p.a;
    }
    char text[256];const int n=std::snprintf(text,sizeof text,"frame=%u stage=%s sampleCount=%zu nonzeroAlpha=%zu nonzeroRGB=%zu invalid=%zu maxAlpha=%.8g\r\n",
        id,stage,image.size(),nzAlpha,nzRgb,invalid,maxAlpha);
    if(n>0&&n<static_cast<int>(sizeof text))append(text);
}
inline void plan(unsigned id,const CpuRenderPlan& p,double progress) noexcept {
    if(!id)return;
    char text[512];const int n=std::snprintf(text,sizeof text,"frame=%u stage=plan progress=%.8g opacity=%.8g identity=%d transparent=%d position=(%.8g,%.8g) anchor=(%.8g,%.8g) invScale=(%.8g,%.8g) mask=%d bounds=(%.8g,%.8g,%.8g,%.8g) shadow=%d stroke=%d glow=%d\r\n",
        id,progress,p.opacity,int(p.identityTransform),int(p.fullyTransparent),p.translateX,p.translateY,p.anchorX,p.anchorY,
        p.invScaleX,p.invScaleY,int(p.hasCropMask),p.cropMinX,p.cropMinY,p.cropMaxX,p.cropMaxY,
        int(p.hasShadow),int(p.hasStroke),int(p.hasGlow));
    if(n>0&&n<static_cast<int>(sizeof text))append(text);
}
}
#else
namespace statemotion::hostdiag {
inline unsigned beginFrame() noexcept {return 0;}
template<class...T>inline void line(T&&...) noexcept {}
template<class...T>inline void status(T&&...) noexcept {}
template<class...T>inline void pixels(T&&...) noexcept {}
template<class...T>inline void plan(T&&...) noexcept {}
}
#endif
