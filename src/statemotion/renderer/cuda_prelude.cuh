// CUDA equivalents of the OpenCL C vector operations used by the compositor.
// The host test uses the exact same source with synthetic launch coordinates.
#ifdef __CUDACC__
#define SM_INFINITY __longlong_as_double(0x7ff0000000000000LL)
#define SM_DEVICE __device__ inline
#define SM_KERNEL extern "C" __global__
#define SM_X (blockIdx.x * blockDim.x + threadIdx.x)
#define SM_Y (blockIdx.y * blockDim.y + threadIdx.y)
#else
#include <cmath>
#define SM_INFINITY HUGE_VAL
#include <algorithm>
using std::isfinite;
using std::min;
#define SM_DEVICE inline
#define SM_KERNEL inline
inline thread_local int SM_X,SM_Y;
#endif
struct V3 { double x,y,z; };
struct V4 {
    double x,y,z,w;
    SM_DEVICE V4(double a=0):x(a),y(a),z(a),w(a){}
    SM_DEVICE V4(double a,double b,double c,double d):x(a),y(b),z(c),w(d){}
    SM_DEVICE V4 operator*(double s)const{return {x*s,y*s,z*s,w*s};}
    SM_DEVICE V4 operator+(V4 b)const{return {x+b.x,y+b.y,z+b.z,w+b.w};}
    SM_DEVICE V4 operator/(double s)const{return {x/s,y/s,z/s,w/s};}
    SM_DEVICE void operator*=(double s){*this=*this*s;}
    SM_DEVICE void operator+=(V4 b){*this=*this+b;}
};
SM_DEVICE double clamp(double x,double a,double b){return fmin(fmax(x,a),b);}
SM_DEVICE V4 clamp(V4 p,double a,double b){
    return {clamp(p.x,a,b),clamp(p.y,a,b),clamp(p.z,a,b),clamp(p.w,a,b)};
}
SM_DEVICE V4 mix(V4 a,V4 b,double t){return a*(1-t)+b*t;}
SM_DEVICE V4 vload4(int,const double* p){return {p[0],p[1],p[2],p[3]};}
