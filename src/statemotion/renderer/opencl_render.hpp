#pragma once
#include "frame_render.hpp"
#include "opencl_kernel.hpp"
#include <array>
#include <cstdlib>
#include <cstdint>
#include <mutex>
#include <memory>
#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#else
#include <dlfcn.h>
#endif

namespace statemotion::compute {
// OpenCL 1.2 ICD entry points used by the x64 plug-in. Load on demand so a
// missing driver cannot prevent Premiere from loading the CPU effect.
class Device {
    using Handle=void*;
    using Bits=std::uint64_t;
    using UInt=std::uint32_t;
    using Int=std::int32_t;
    using Size=std::size_t;
#ifdef _WIN32
    HMODULE module=LoadLibraryExW(L"OpenCL.dll",nullptr,LOAD_LIBRARY_SEARCH_SYSTEM32);
    auto symbol(const char* name){return GetProcAddress(module,name);}
#else
    Handle module=dlopen("libOpenCL.so.1",RTLD_NOW|RTLD_LOCAL);
    auto symbol(const char* name){return dlsym(module,name);}
#endif
    Int (*platforms)(UInt,Handle*,UInt*);
    Int (*devices)(Handle,Bits,UInt,Handle*,UInt*);
    Handle (*context)(const intptr_t*,UInt,const Handle*,void(*)(const char*,const void*,Size,void*),void*,Int*);
    Handle (*queue)(Handle,Handle,Bits,Int*);
    Handle (*program)(Handle,UInt,const char**,const Size*,Int*);
    Int (*build)(Handle,UInt,const Handle*,const char*,void(*)(Handle,void*),void*);
    Handle (*kernel)(Handle,const char*,Int*);
    Handle (*buffer)(Handle,Bits,Size,void*,Int*);
    Int (*argument)(Handle,UInt,Size,const void*);
    Int (*dispatch)(Handle,Handle,UInt,const Size*,const Size*,const Size*,UInt,const Handle*,Handle*);
    Int (*read)(Handle,Handle,UInt,Size,Size,void*,UInt,const Handle*,Handle*);
    Int (*releaseMem)(Handle),(*releaseProgram)(Handle),(*releaseKernel)(Handle),
        (*releaseQueue)(Handle),(*releaseContext)(Handle);
    Handle ctx=nullptr,q=nullptr,fn=nullptr;
    std::mutex lock;
    bool load(){
        if(!module)return false;
#define SM_CL(field,name) field=reinterpret_cast<decltype(field)>(symbol("cl" #name));if(!field)return false
        SM_CL(platforms,GetPlatformIDs);
        SM_CL(devices,GetDeviceIDs);
        SM_CL(context,CreateContext);
        SM_CL(queue,CreateCommandQueue);
        SM_CL(program,CreateProgramWithSource);
        SM_CL(build,BuildProgram);
        SM_CL(kernel,CreateKernel);
        SM_CL(buffer,CreateBuffer);
        SM_CL(argument,SetKernelArg);
        SM_CL(dispatch,EnqueueNDRangeKernel);
        SM_CL(read,EnqueueReadBuffer);
        SM_CL(releaseMem,ReleaseMemObject);
        SM_CL(releaseProgram,ReleaseProgram);
        SM_CL(releaseKernel,ReleaseKernel);
        SM_CL(releaseQueue,ReleaseCommandQueue);
        SM_CL(releaseContext,ReleaseContext);
#undef SM_CL
        return true;
    }
    void reset(){
        if(fn)releaseKernel(fn);
        if(q)releaseQueue(q);
        if(ctx)releaseContext(ctx);
        fn=q=ctx=nullptr;
    }
    bool init(Handle dev){
        ctx=context(nullptr,1,&dev,nullptr,nullptr,nullptr);
        if(!ctx)return false;
        q=queue(ctx,dev,0,nullptr);
        if(!q)return false;
        const char* text=source;
        Handle code=program(ctx,1,&text,nullptr,nullptr);
        if(!code)return false;
        if(build(code,1,&dev,"-cl-std=CL1.2",nullptr,nullptr)==0)
            fn=kernel(code,"composite",nullptr);
        releaseProgram(code);
        return fn!=nullptr;
    }
    struct Buffer {
        Device& owner;
        Handle value;
        ~Buffer(){if(value)owner.releaseMem(value);}
    };
public:
    explicit Device(bool softwareTest=false){
        if(!load())return;
        Handle ids[16];UInt count=0;
        if(platforms(16,ids,&count))return;
        for(UInt i=0;i<count&&i<16;i++){
            Handle list[16];UInt n=0;
            const Bits type=softwareTest?2:4; // CL_DEVICE_TYPE_CPU or GPU
            if(devices(ids[i],type,16,list,&n))continue;
            for(UInt j=0;j<n&&j<16;j++){
                if(init(list[j]))return;
                reset();
            }
        }
    }
    ~Device(){
        reset();
#ifdef _WIN32
        if(module)FreeLibrary(module);
#else
        if(module)dlclose(module);
#endif
    }
    bool ready()const{return fn!=nullptr;}
    bool run(const std::vector<CpuRenderPlan>& plans,const Pixel* input,Pixel* output,int w,int h){
        static_assert(sizeof(Pixel)==sizeof(double)*4);
        if(!fn||!input||!output||w<=0||h<=0||plans.empty()||plans.size()>64)return false;
        // Never stall another Premiere worker behind a long device render.
        std::unique_lock<std::mutex> guard(lock,std::try_to_lock);
        if(!guard.owns_lock())return false;
        constexpr int stride=35;
        bool needsGlow=false;
        std::array<std::array<double,stride>,64> data;
        const int sw=plans.front().srcW,sh=plans.front().srcH,count=static_cast<int>(plans.size());
        if(sw<=0||sh<=0)return false;
        for(int i=0;i<count;i++){
            const auto& p=plans[i];
            if(p.srcW!=sw||p.srcH!=sh)return false;
            const auto& a=p.strokeColor1;
            const auto& b=p.strokeColor2;
            const double extent=std::max(1.0,std::abs(p.strokeGradientDx)*(p.cropMaxX-p.cropMinX)+
                                             std::abs(p.strokeGradientDy)*(p.cropMaxY-p.cropMinY));
            data[i]={p.invScaleX,p.invScaleY,p.cosR,p.sinR,p.anchorX,p.anchorY,p.translateX,p.translateY,
                     p.fullyTransparent?0.0:p.opacity,p.cropCenterX,p.cropCenterY,p.cropHalfInnerW,p.cropHalfInnerH,
                     p.cornerRadiusPx,double(p.hasCropMask),double(p.identityTransform),p.hasStroke?p.strokeWidthPx:0.0,
                     p.strokeGradientDx,p.strokeGradientDy,extent,p.strokeGradientPhaseOffset,
                     a.r,a.g,a.b,a.a,b.r,b.g,b.b,b.a,
                     p.hasShadow?p.shadowOpacity:0.0,p.shadowOffsetX,p.shadowOffsetY,
                     std::clamp(std::ceil(p.shadowSoftnessPx),0.0,5.0),p.hasGlow?p.glowAmount:0.0,
                     std::clamp(std::ceil(p.glowRadiusPx),0.0,double(std::max(w,h)))};
            needsGlow=needsGlow||p.hasGlow;
        }
        constexpr Bits copyReadOnly=(1<<5)|(1<<2),readWrite=1;
        const Size bytes=Size(w)*h*sizeof(Pixel);
        Buffer src{*this,buffer(ctx,copyReadOnly,Size(sw)*sh*sizeof(Pixel),const_cast<Pixel*>(input),nullptr)};
        Buffer dst{*this,buffer(ctx,readWrite,bytes,nullptr,nullptr)};
        Buffer args{*this,buffer(ctx,copyReadOnly,count*sizeof(data[0]),data.data(),nullptr)};
        const Size scratch=needsGlow?Size(w)*h*sizeof(double):sizeof(double);
        Buffer horizontal{*this,buffer(ctx,readWrite,scratch,nullptr,nullptr)};
        Buffer glow{*this,buffer(ctx,readWrite,scratch,nullptr,nullptr)};
        if(!src.value||!dst.value||!args.value||!horizontal.value||!glow.value)return false;
        auto set=[&](UInt index,const auto& value){return argument(fn,index,sizeof(value),&value)==0;};
        if(!set(0,src.value)||!set(1,dst.value)||!set(2,args.value)||!set(3,count)||
           !set(4,sw)||!set(5,sh)||!set(6,stride))return false;
        if(!set(7,horizontal.value)||!set(8,glow.value)||!set(9,w)||!set(10,h))return false;
        auto launch=[&](int pass){
            const Size global[]={pass==1?1u:Size(w),pass==2?1u:Size(h)};
            return set(13,pass)&&dispatch(q,fn,2,nullptr,global,nullptr,0,nullptr,nullptr)==0;
        };
        for(int i=0;i<count;){
            const int last=needsGlow?i+1:count;
            if(!set(11,i)||!set(12,last))return false;
            if(plans[i].hasGlow&&(!launch(1)||!launch(2)))return false;
            if(!launch(0))return false;
            i=last;
        }
        return read(q,dst.value,1,0,bytes,output,0,nullptr,nullptr)==0;
    }
};

// Release the driver during PF_Cmd_GLOBAL_SETDOWN, before Windows unloads
// the plug-in under the loader lock. In-flight frames retain their reference.
inline std::mutex deviceMutex;
inline std::shared_ptr<Device> device;
inline void shutdown(){
    std::lock_guard<std::mutex> guard(deviceMutex);
    device.reset();
}
inline bool tryRender(const FrameRenderInput& frame,const Pixel* input,Pixel* output,int w,int h) noexcept {
    try{
        if(std::getenv("STATEMOTION_DISABLE_OPENCL"))return false;
        const auto plans=framePlans(frame);
        std::shared_ptr<Device> active;
        {
            std::unique_lock<std::mutex> guard(deviceMutex,std::try_to_lock);
            if(!guard.owns_lock())return false;
            if(!device){
                device=std::make_shared<Device>();
#ifdef _WIN32
                OutputDebugStringA(device->ready()?"StateMotion: OpenCL GPU ready\n":"StateMotion: using CPU renderer\n");
#endif
            }
            active=device;
        }
        return active->run(plans,input,output,w,h);
    }catch(...){return false;}
}
}
