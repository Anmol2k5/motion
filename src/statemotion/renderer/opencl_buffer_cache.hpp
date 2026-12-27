// Exact-size memory object reuse for the isolated OpenCL compute path.
// Independent of OpenCL headers so size arithmetic and ownership can be tested
// without a physical device or Adobe's SDK. The Device owns the cache.
#pragma once
#include <algorithm>
#include <array>
#include <cstddef>
#include <cstdint>
#include <limits>
namespace statemotion::compute {

using BufferSizes = std::array<std::size_t,5>; // source,destination,plans,horizontal,glow

inline bool imageBytes(int width,int height,std::size_t item,std::size_t& bytes) noexcept {
    // Kernel uses int loop counters. Keep the image element count in range.
    // Oversized extents also risk signed radius-window arithmetic in the
    // OpenCL C kernel. 32K is well beyond 8K delivery while staying bounded.
    if(width<=0||height<=0||width>32768||height>32768||item==0||
       width>std::numeric_limits<int>::max()/height)return false;
    const auto count=static_cast<std::size_t>(width)*static_cast<std::size_t>(height);
    if(count>std::numeric_limits<std::size_t>::max()/item)return false;
    bytes=count*item;return true;
}
inline bool bufferSizes(int sw,int sh,int w,int h,std::size_t planBytes,bool glow,
                        std::size_t pixelBytes,BufferSizes& out) noexcept {
    std::size_t src=0,dst=0,work=sizeof(double);
    if(!imageBytes(sw,sh,pixelBytes,src)||!imageBytes(w,h,pixelBytes,dst)||
       (glow&&!imageBytes(w,h,sizeof(double),work))||planBytes==0)return false;
    out={src,dst,planBytes,work,work};return true;
}
inline bool bufferBudget(const BufferSizes& sizes,std::uint64_t maxAllocation,
                         std::uint64_t totalBudget,std::uint64_t& total) noexcept {
    total=0;
    for(const auto size:sizes){
        if(size==0||size>maxAllocation||size>totalBudget-total)return false;
        total+=size;
    }
    return true;
}

template<typename Handle> class ExactBuffers {
public:
    ExactBuffers()=default;
    ExactBuffers(const ExactBuffers&)=delete;
    ExactBuffers& operator=(const ExactBuffers&)=delete;
    // Owner must call clear before releasing its context.
    template<class Releaser> void clear(Releaser&& release) noexcept {
        for(auto& handle:handles_){
            if(handle)release(handle);
            handle={};
        }
        sizes_={};
    }
    // Same request: no allocation at all. Changed request: release mismatched
    // buffers first, then allocate missing ones, so swapping 4K for 8K cannot
    // hold both complete sets simultaneously. Clear all on partial failure.
    // Caller serializes all queue access and promises no pending host writes.
    template<class Allocator,class Releaser>
    bool ensure(const BufferSizes& request,Allocator&& allocate,Releaser&& release) noexcept {
        for(std::size_t i=0;i<request.size();++i){
            if(sizes_[i]!=request[i]){
                if(handles_[i]) release(handles_[i]);
                handles_[i]={}; sizes_[i]=0;
            }
        }
        try {
            for(std::size_t i=0;i<request.size();++i){
                if(!handles_[i]){
                    if(request[i]==0){clear(release);return false;}
                    handles_[i]=allocate(i,request[i]);
                    if(!handles_[i]){clear(release);return false;}
                    sizes_[i]=request[i];
                }
            }
        } catch(...) {clear(release);return false;}
        return true;
    }
    Handle operator[](std::size_t index) const noexcept {return handles_[index];}
    const BufferSizes& sizes()const noexcept{return sizes_;}
private:
    std::array<Handle,5> handles_{};
    BufferSizes sizes_{};
};

} // namespace statemotion::compute
