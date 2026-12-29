#pragma once
#include "gpu_plans.hpp"
#include "opencl_buffer_cache.hpp"
#include "cuda_ptx.hpp"
#include <mutex>
#include <chrono>
#include <memory>
#include <cstdlib>
#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#else
#include <dlfcn.h>
#endif

namespace statemotion::cuda {
// Only the x64 CUDA Driver API is used. Never change the primary context
// belonging to Premiere. An isolated context owns the module and allocations.
class Device {
    using Ptr=std::uint64_t;
    using Handle=void*;
    static_assert(sizeof(Handle)==8 && sizeof(Pixel)==4*sizeof(double));
#ifdef _WIN32
    HMODULE driver=LoadLibraryExW(L"nvcuda.dll",nullptr,LOAD_LIBRARY_SEARCH_SYSTEM32);
    auto symbol(const char* name){return GetProcAddress(driver,name);}
#else
    Handle driver=dlopen("libcuda.so.1",RTLD_LOCAL|RTLD_NOW);
    auto symbol(const char* name){return dlsym(driver,name);}
#endif
    int (*init)(unsigned){};
    int (*getDevice)(int*,int){};
    int (*create)(Handle*,unsigned,int){};
    int (*destroy)(Handle){};
    int (*push)(Handle){};
    int (*pop)(Handle*){};
    int (*load)(Handle*,const void*){};
    int (*find)(Handle*,Handle,const char*){};
    int (*info)(size_t*,size_t*){};
    int (*alloc)(Ptr*,size_t){};
    int (*release)(Ptr){};
    int (*upload)(Ptr,const void*,size_t){};
    int (*download)(void*,Ptr,size_t){};
    int (*launch)(Handle,unsigned,unsigned,unsigned,unsigned,unsigned,unsigned,unsigned,Handle,void**,void**){};
    Handle context{},module{},kernel{};
    compute::ExactBuffers<Ptr> buffers;
    bool healthy=false;
    bool bind(){
        if(!driver)return false;
#define SM_CU(fn,name) if(!(fn=reinterpret_cast<decltype(fn)>(symbol("cu" #name))))return false
        SM_CU(init,Init); SM_CU(getDevice,DeviceGet);
        SM_CU(create,CtxCreate_v2); SM_CU(destroy,CtxDestroy_v2);
        SM_CU(push,CtxPushCurrent_v2); SM_CU(pop,CtxPopCurrent_v2);
        SM_CU(load,ModuleLoadData); SM_CU(find,ModuleGetFunction);
        SM_CU(info,MemGetInfo_v2); SM_CU(alloc,MemAlloc_v2); SM_CU(release,MemFree_v2);
        SM_CU(upload,MemcpyHtoD_v2); SM_CU(download,MemcpyDtoH_v2);
        SM_CU(launch,LaunchKernel);
#undef SM_CU
        return true;
    }
    bool dispatch(compute::PackedPlans& packed,const Pixel* input,Pixel* output,int w,int h,
                  const compute::BufferSizes& sizes){
        size_t available{},total{};
        std::uint64_t needed{};
        if(info(&available,&total)||!compute::bufferBudget(sizes,total,total/4,needed))return false;
        auto freeBuffer=[&](Ptr p){release(p);};
        if(!buffers.ensure(sizes,[&](size_t,size_t n){
            Ptr p{};
            return alloc(&p,n)==0?p:Ptr{};
        },freeBuffer))return false;
        if(upload(buffers[0],input,sizes[0])||upload(buffers[2],packed.data.data(),sizes[2]))return false;
        Ptr src=buffers[0],dst=buffers[1],plans=buffers[2],horizontal=buffers[3],glow=buffers[4];
        int stride=packed.stride,first=0,last=0,pass=0;
        void* args[]={&src,&dst,&plans,&packed.count,&packed.sw,&packed.sh,&stride,
                      &horizontal,&glow,&w,&h,&first,&last,&pass};
        auto enqueue=[&](int stage){
            pass=stage;
            unsigned bx=stage==1?1:16,by=stage==2?1:8;
            return launch(kernel,stage==1?1:(w+bx-1)/bx,stage==2?1:(h+by-1)/by,
                          1,bx,by,1,0,nullptr,args,nullptr)==0;
        };
        while(first<packed.count){
            last=packed.needsGlow?first+1:packed.count;
            if(packed.data[first][8]>0&&packed.data[first][33]>0&&(!enqueue(1)||!enqueue(2)))return false;
            if(!enqueue(0))return false;
            first=last;
        }
        // Synchronous read in the same stream completes all kernel work.
        if(download(output,dst,sizes[1]))return false;
        if(needed>512ull*1024*1024)buffers.clear(freeBuffer);
        for(int i=0;i<w*h;++i){
            const auto& p=output[i];
            if(!std::isfinite(p.r)||!std::isfinite(p.g)||!std::isfinite(p.b)||!std::isfinite(p.a))return false;
        }
        return true;
    }
public:
    Device(){
        int ordinal{};
        if(!bind()||init(0)||getDevice(&ordinal,0)||create(&context,0,ordinal))return;
        const bool loaded=!load(&module,ptx)&&!find(&kernel,module,"composite");
        Handle previous{};
        healthy=pop(&previous)==0&&previous==context&&loaded;
        if(healthy&&!compute::verifyDevicePixels(*this))healthy=false;
    }
    ~Device(){
        // Context destruction also releases all allocations and loaded modules.
        if(context)destroy(context);
#ifdef _WIN32
        if(driver)FreeLibrary(driver);
#else
        if(driver)dlclose(driver);
#endif
    }
    bool ready()const{return healthy;}
    size_t cachedBytes()const{size_t size=0;for(auto n:buffers.sizes())size+=n;return size;}
    bool run(const std::vector<CpuRenderPlan>& plans,const Pixel* input,Pixel* output,int w,int h){
        compute::PackedPlans packed;
        compute::BufferSizes sizes{};
        if(!healthy||!input||!output||!packed.pack(plans,w,h)||
           !compute::bufferSizes(packed.sw,packed.sh,w,h,packed.count*sizeof(packed.data[0]),
                                 packed.needsGlow,sizeof(Pixel),sizes))return false;
        if(push(context)){healthy=false;return false;}
        Handle previous{};
        const bool ok=dispatch(packed,input,output,w,h,sizes);
        healthy=pop(&previous)==0&&previous==context&&ok;
        return healthy;
    }
};
inline std::mutex mutex;
inline std::unique_ptr<Device> device;
inline std::chrono::steady_clock::time_point nextAttempt{};
inline void shutdown(){
    std::lock_guard<std::mutex> guard(mutex);
    device.reset();
    nextAttempt={};
}
inline bool tryRender(const FrameRenderInput& frame,const Pixel* src,Pixel* dst,int w,int h) noexcept {
    try{
        const auto flag=std::getenv("STATEMOTION_ENABLE_CUDA");
        if(!flag||flag[0]!='1'||flag[1]||w<=0||h<=0||size_t(w)*h<256*1024u)return false;
        std::unique_lock<std::mutex> guard(mutex,std::try_to_lock);
        if(!guard.owns_lock())return false;
        // Never keep a poisoned context or its VRAM until application exit.
        // Only one worker retries after cooldown, never in the failed frame.
        constexpr auto cooldown=std::chrono::seconds(10);
        if(!device){
            const auto now=std::chrono::steady_clock::now();
            if(now<nextAttempt)return false;
            nextAttempt=now+cooldown;
            device=std::make_unique<Device>();
        }
        const bool completed=device->ready()&&device->run(framePlans(frame),src,dst,w,h);
        if(!device->ready()){
            device.reset();
            nextAttempt=std::chrono::steady_clock::now()+cooldown;
        }
        return completed;
    }catch(...){return false;}
}
}
