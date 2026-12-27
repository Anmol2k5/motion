#include "opencl_buffer_cache.hpp"
#include <cstdio>
#include <cstdlib>
#include <limits>
#include <set>
#include <stdexcept>
using namespace statemotion::compute;
void check(bool ok,const char* message){if(!ok){std::fprintf(stderr,"FAIL %s\n",message);std::exit(1);}}
int main(){
    BufferSizes sizes{};
    std::uint64_t total=99;
    check(bufferSizes(1920,1080,1920,1080,7*35*8,true,32,sizes),"HD sizes");
    check(sizes[0]==66355200&&sizes[1]==66355200&&sizes[3]==16588800,"HD exact bytes");
    check(bufferBudget(sizes,128ull<<20,256ull<<20,total)&&total==165889960, "HD total");
    check(!bufferBudget(sizes,32ull<<20,256ull<<20,total),"per-allocation refusal");
    check(!bufferBudget(sizes,128ull<<20,64ull<<20,total),"total budget refusal");
    BufferSizes huge;
    check(!bufferSizes(std::numeric_limits<int>::max(),2,1,1,1,false,32,huge),"kernel counter overflow");
    check(!bufferSizes(0,1,1,1,1,false,32,huge),"invalid source");
    check(!bufferSizes(1,1,1,1,0,false,32,huge),"empty plans");
    check(bufferSizes(7680,4320,7680,4320,35*8,false,32,huge),"8K bytes");
    check(huge[0]==1061683200ull&&huge[3]==sizeof(double),"8K scratch");
    check(!bufferBudget(huge,4ull<<30,1ull<<30,total),"8K conservative budget");
    ExactBuffers<unsigned> cache;
    unsigned allocationCount=0,releaseCount=0,failAt=0;
    std::set<unsigned> live;
    auto allocate=[&](std::size_t,std::size_t)->unsigned{
        auto n=++allocationCount;if(n==failAt)return 0;live.insert(n);return n;};
    auto release=[&](unsigned h)noexcept{
        check(live.erase(h)==1,"duplicate or unknown release");++releaseCount;
    };
    check(cache.ensure(sizes,allocate,release)&&allocationCount==5&&live.size()==5,"cold");
    auto src=cache[0],dst=cache[1],args=cache[2];
    check(cache.ensure(sizes,allocate,release)&&allocationCount==5&&releaseCount==0,"reuse");
    auto resized=sizes;resized[2]+=280;resized[3]=resized[4]=8;
    check(cache.ensure(resized,allocate,release)&&allocationCount==8&&releaseCount==3,"only mismatched replacements");
    check(cache[0]==src&&cache[1]==dst&&cache[2]!=args,"exact identities retained");
    failAt=allocationCount+2;
    check(!cache.ensure(sizes,allocate,release)&&live.empty(),"partial failure releases every allocation");
    check(cache.ensure(sizes,allocate,release)&&live.size()==5,"fresh set after failure");
    cache.clear(release);cache.clear(release);
    check(live.empty(),"idempotent orderly shutdown");
    auto throws=[&](std::size_t,std::size_t)->unsigned{throw std::bad_alloc();};
    check(!cache.ensure(sizes,throws,release)&&live.empty(),"exception safety");
    std::puts("OpenCL buffer sizes, memory limits, exact reuse, resize, partial failure and idempotent release passed (host fake handles only)");
}
