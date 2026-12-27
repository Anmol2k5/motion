#pragma once
#include "frame_render.hpp"
#include "opencl_kernel.hpp"
#include "opencl_buffer_cache.hpp"
#include <array>
#include <atomic>
#include <chrono>
#include <limits>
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
    Int (*info)(Handle,UInt,Size,void*,Size*);
    Handle (*context)(const intptr_t*,UInt,const Handle*,void(*)(const char*,const void*,Size,void*),void*,Int*);
    Handle (*queue)(Handle,Handle,Bits,Int*);
    Handle (*program)(Handle,UInt,const char**,const Size*,Int*);
    Int (*build)(Handle,UInt,const Handle*,const char*,void(*)(Handle,void*),void*);
    Handle (*kernel)(Handle,const char*,Int*);
    Handle (*buffer)(Handle,Bits,Size,void*,Int*);
    Int (*argument)(Handle,UInt,Size,const void*);
    Int (*dispatch)(Handle,Handle,UInt,const Size*,const Size*,const Size*,UInt,const Handle*,Handle*);
    Int (*read)(Handle,Handle,UInt,Size,Size,void*,UInt,const Handle*,Handle*);
    Int (*write)(Handle,Handle,UInt,Size,Size,const void*,UInt,const Handle*,Handle*);
    Int (*finish)(Handle);
    Int (*releaseMem)(Handle),(*releaseProgram)(Handle),(*releaseKernel)(Handle),
        (*releaseQueue)(Handle),(*releaseContext)(Handle);
    Handle ctx=nullptr,q=nullptr,fn=nullptr;
    std::mutex lock;
    std::atomic<bool> healthy{false};
    Bits maxAllocation=0,globalMemory=0;
    ExactBuffers<Handle> buffers;
    // Do not pin 8K FP64 allocations while Premiere is idle.
    static constexpr Bits retainedLimit=512ull*1024*1024;
    void releaseBuffers() noexcept {
        buffers.clear([this](Handle value) noexcept { releaseMem(value); });
    }
    bool load(){
        if(!module)return false;
#define SM_CL(field,name) field=reinterpret_cast<decltype(field)>(symbol("cl" #name));if(!field)return false
        SM_CL(platforms,GetPlatformIDs);
        SM_CL(devices,GetDeviceIDs);
        SM_CL(info,GetDeviceInfo);
        SM_CL(context,CreateContext);
        SM_CL(queue,CreateCommandQueue);
        SM_CL(program,CreateProgramWithSource);
        SM_CL(build,BuildProgram);
        SM_CL(kernel,CreateKernel);
        SM_CL(buffer,CreateBuffer);
        SM_CL(argument,SetKernelArg);
        SM_CL(dispatch,EnqueueNDRangeKernel);
        SM_CL(read,EnqueueReadBuffer);
        SM_CL(write,EnqueueWriteBuffer);
        SM_CL(finish,Finish);
        SM_CL(releaseMem,ReleaseMemObject);
        SM_CL(releaseProgram,ReleaseProgram);
        SM_CL(releaseKernel,ReleaseKernel);
        SM_CL(releaseQueue,ReleaseCommandQueue);
        SM_CL(releaseContext,ReleaseContext);
#undef SM_CL
        return true;
    }
    void reset(){
        healthy.store(false,std::memory_order_release);
        // Upload and read are blocking. Complete queued device-only work,
        // including a partially dispatched failed frame, before orderly unload.
        if(q)finish(q);
        releaseBuffers();
        if(fn)releaseKernel(fn);
        if(q)releaseQueue(q);
        if(ctx)releaseContext(ctx);
        fn=q=ctx=nullptr;
        maxAllocation=globalMemory=0;
    }
    bool init(Handle dev){
        // OpenCL kernel uses optional FP64, so don't assume every GPU/ICD
        // can run it. Values below are Khronos cl_device_info constants.
        UInt available=0,compiler=0;
        Bits fp64=0;
        auto get=[&](UInt key,auto& value){return info(dev,key,sizeof(value),&value,nullptr)==0;};
        if(!get(0x1027,available)||!available||!get(0x1028,compiler)||!compiler||
           !get(0x1032,fp64)||!fp64||!get(0x1010,maxAllocation)||!maxAllocation||
           !get(0x101F,globalMemory)||!globalMemory)return false;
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
        healthy.store(fn!=nullptr,std::memory_order_release);
        // Compilation alone is not a correctness signal. Before accepting any
        // Premiere frame, execute the actual kernel with non-flat alpha,
        // geometry, shutter sampling and FX on this specific driver.
        if(!ready())return false;
        if(!verifyDevicePixels()){
            healthy.store(false,std::memory_order_release);
            return false;
        }
        return true;
    }
    bool verifyDevicePixels() noexcept {
        try{
            constexpr int w=17,h=13;
            std::array<Pixel,w*h> sourcePixels{},expected{},actual{};
            for(int y=0;y<h;++y)for(int x=0;x<w;++x){
                const auto a=double((x*11+y*17)%37)/36;
                sourcePixels[y*w+x]={a*.71,a*double(x)/w,a*.26,a};
            }
            struct SampleContext { const Pixel* pixels; int width; };
            SampleContext sampleContext{sourcePixels.data(),w};
            auto sample=[](void* src,int x,int y)->Pixel{
                const auto* c=static_cast<const SampleContext*>(src);
                return c->pixels[static_cast<std::size_t>(y)*c->width+x];
            };
            FrameRenderInput f;
            f.dimensions={w,h,w,h};
            f.progress.alignment=ids::AlignmentMode::EntireClip;
            f.progress.visibleDurationSeconds=1;
            f.progress.visibleElapsedSeconds=.43;
            f.a.positionNormX=.43;f.a.positionNormY=.51;
            f.b.positionNormX=.71;f.b.positionNormY=.31;
            f.a.scaleX=.81;f.b.scaleY=.92;f.b.rotationRadians=.19;f.b.opacity=.8;
            f.effectsA.cropLeft=.07;f.effectsB.cornerRadius=.2;
            f.effectsA.strokeEnabled=f.effectsB.strokeEnabled=true;
            f.effectsA.strokeWidth=f.effectsB.strokeWidth=1.1;
            f.effectsA.strokeColor1={.91,.2,.15,.7};f.effectsB.strokeColor2={.3,.51,.93,.4};
            f.effectsA.shadowOpacity=f.effectsB.shadowOpacity=.4;
            f.effectsA.shadowSoftness=f.effectsB.shadowSoftness=1;
            f.effectsA.shadowDistance=f.effectsB.shadowDistance=2;
            f.effectsA.glowEnabled=f.effectsB.glowEnabled=true;
            f.effectsA.glowAmount=f.effectsB.glowAmount=.6;
            f.effectsA.glowRadius=f.effectsB.glowRadius=2;
            f.gradientCycleSpeed=.09;f.shutterSeconds=.21;f.sampleCount=3;
            renderFrame(f,sample,&sampleContext,w,h,expected.data());
            if(!run(framePlans(f),sourcePixels.data(),actual.data(),w,h))return false;
            for(std::size_t i=0;i<expected.size();++i){
                const auto a=expected[i],b=actual[i];
                const double error=std::abs(a.r-b.r)+std::abs(a.g-b.g)+std::abs(a.b-b.b)+std::abs(a.a-b.a);
                if(!(error<1e-8))return false;
            }
            return true;
        }catch(...){return false;}
    }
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
    bool ready()const noexcept{return healthy.load(std::memory_order_acquire);}
    // Exposed for benchmark/real driver checks, not host diagnostics or keys.
    Bits cachedBytes(){
        std::unique_lock<std::mutex> guard(lock);
        Bits total=0;for(auto bytes:buffers.sizes())total+=bytes;return total;
    }
    bool run(const std::vector<CpuRenderPlan>& plans,const Pixel* input,Pixel* output,int w,int h){
        static_assert(sizeof(Pixel)==sizeof(double)*4);
        if(!ready()||!input||!output||w<=0||h<=0||plans.empty()||plans.size()>64)return false;
        // Never stall another Premiere worker behind a long device render.
        std::unique_lock<std::mutex> guard(lock,std::try_to_lock);
        if(!guard.owns_lock()||!ready())return false;
        // Any actual allocation/queue failure poisons this standalone device
        // instance. The CPU path recomputes the whole frame. No retrying an
        // unknown partial result, and no reuse before session recreation.
        auto fail=[&]() noexcept {
            healthy.store(false,std::memory_order_release);
            // No host buffer remains borrowed (writes/reads were blocking).
            // Enqueued commands retain OpenCL memory object references.
            releaseBuffers();
            return false;
        };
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
            for(const double value:data[i])if(!std::isfinite(value))return false;
            needsGlow=needsGlow||(p.hasGlow&&!p.fullyTransparent);
        }
        BufferSizes sizes{};
        Bits total=0;
        // Leave most reported VRAM to Premiere/other instances. This is a
        // conservative bound, NOT a claim that all reported memory is free.
        if(!bufferSizes(sw,sh,w,h,count*sizeof(data[0]),needsGlow,sizeof(Pixel),sizes)||
           !bufferBudget(sizes,maxAllocation,globalMemory/4,total))return false;
        constexpr Bits readOnly=(1<<2),readWrite=1;
        if(!buffers.ensure(sizes,[&](std::size_t slot,Size bytes){
            const Bits flags=(slot==0||slot==2)?readOnly:readWrite;
            return buffer(ctx,flags,bytes,nullptr,nullptr);
        },[&](Handle mem){ releaseMem(mem); }))return fail();
        // Always refresh both payloads, even when allocation is reused.
        // Blocking writes avoid dangling host pointers on an error path.
        if(write(q,buffers[0],1,0,sizes[0],input,0,nullptr,nullptr)!=0||
           write(q,buffers[2],1,0,sizes[2],data.data(),0,nullptr,nullptr)!=0)return fail();
        auto set=[&](UInt index,const auto& value){return argument(fn,index,sizeof(value),&value)==0;};
        if(!set(0,buffers[0])||!set(1,buffers[1])||!set(2,buffers[2])||!set(3,count)||
           !set(4,sw)||!set(5,sh)||!set(6,stride))return fail();
        if(!set(7,buffers[3])||!set(8,buffers[4])||!set(9,w)||!set(10,h))return fail();
        auto launch=[&](int pass){
            const Size global[]={pass==1?1u:Size(w),pass==2?1u:Size(h)};
            return set(13,pass)&&dispatch(q,fn,2,nullptr,global,nullptr,0,nullptr,nullptr)==0;
        };
        for(int i=0;i<count;){
            const int last=needsGlow?i+1:count;
            if(!set(11,i)||!set(12,last))return fail();
            if(plans[i].hasGlow&&!plans[i].fullyTransparent&&(!launch(1)||!launch(2)))return fail();
            if(!launch(0))return fail();
            i=last;
        }
        if(read(q,buffers[1],1,0,sizes[1],output,0,nullptr,nullptr)!=0)return fail();
        // Do not let a broken driver return NaN or infinity into the Adobe
        // world's integer pixel conversion. Recompute on CPU instead.
        for(Size i=0;i<sizes[1]/sizeof(Pixel);++i){
            const auto& px=output[i];
            if(!std::isfinite(px.r)||!std::isfinite(px.g)||!std::isfinite(px.b)||!std::isfinite(px.a))
                return fail();
        }
        // Successful blocking read proves the queue finished this frame.
        if(total>retainedLimit)releaseBuffers();
        return true;
    }
};

// Release the driver during PF_Cmd_GLOBAL_SETDOWN, before Windows unloads
// the plug-in under the loader lock. In-flight frames retain their reference.
inline std::mutex deviceMutex;
inline std::shared_ptr<Device> device;
inline std::chrono::steady_clock::time_point retryAfter{};
inline constexpr auto retryDelay=std::chrono::seconds(10);
inline void shutdown(){
    std::shared_ptr<Device> retired;
    {
        std::lock_guard<std::mutex> guard(deviceMutex);
        retired=std::move(device);
        retryAfter={};
    }
    // Destruction/driver shutdown stays outside the process-wide lock.
}
inline bool tryRender(const FrameRenderInput& frame,const Pixel* input,Pixel* output,int w,int h) noexcept {
    try{
        if(std::getenv("STATEMOTION_DISABLE_OPENCL")||!input||!output||w<=0||h<=0||
           w>std::numeric_limits<int>::max()/h)return false;
        // Small previews and identity/fully transparent plans are cheaper
        // to handle without initializing a second compute context or moving
        // a host frame across the bus. The threshold is conservative, not a
        // substitute for measured hardware-specific tuning.
        if(static_cast<std::size_t>(w)*h < 256*1024u)return false;
        const auto plans=framePlans(frame);
        if(plans.empty()||std::all_of(plans.begin(),plans.end(),[](const auto& p){
            return p.fullyTransparent||p.identityTransform;}))return false;
        const auto now=std::chrono::steady_clock::now();
        std::shared_ptr<Device> active,retired;
        {
            std::unique_lock<std::mutex> guard(deviceMutex,std::try_to_lock);
            if(!guard.owns_lock())return false;
            if(!device||!device->ready()){
                if(now<retryAfter)return false; // offline/failed driver cooldown
                retired=std::move(device);
                retryAfter=now+retryDelay;
                device=std::make_shared<Device>();
                retryAfter=std::chrono::steady_clock::now()+retryDelay;
#ifdef _WIN32
                OutputDebugStringA(device->ready()?"StateMotion: standalone OpenCL GPU ready\n":"StateMotion: using CPU renderer\n");
#endif
            }
            active=device;
        }
        if(!active->ready())return false;
        const bool completed=active->run(plans,input,output,w,h);
        if(!completed&&!active->ready()){
            // Try again only after an interval, never in the failed frame.
            std::unique_lock<std::mutex> guard(deviceMutex,std::try_to_lock);
            if(guard.owns_lock()&&device==active)retryAfter=std::chrono::steady_clock::now()+retryDelay;
        }
        return completed;
    }catch(...){return false;}
}
}
