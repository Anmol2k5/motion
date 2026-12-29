// StateMotion — Phase 0.1 vertical slice: CPU/software transform renderer.
// See transform_render.h for scope and clean-room note.

#include "transform_render.h"
#include "transform_state.hpp"

#include <algorithm>
#include <cmath>
#include <initializer_list>

namespace statemotion {

double safeScale(double value) {
    constexpr double epsilon = 1e-4;
    if (std::abs(value) >= epsilon) return value;
    // Honor sign including negative zero so -0 maps to -epsilon (mirroring-safe).
    return std::signbit(value) ? -epsilon : epsilon;
}

RendererTransformState interpolate(const RendererTransformState& a, const RendererTransformState& b, double p) {
    double t = std::isfinite(p) ? p : 0.0;
    RendererTransformState r;
    r.positionX = interpolateScalar(a.positionX,b.positionX,t);
    r.positionY = interpolateScalar(a.positionY,b.positionY,t);
    r.scaleX = interpolateScalar(a.scaleX,b.scaleX,t);
    r.scaleY = interpolateScalar(a.scaleY,b.scaleY,t);
    r.rotationDeg = interpolateScalar(a.rotationDeg,b.rotationDeg,t);
    r.anchorX = interpolateScalar(a.anchorX,b.anchorX,t);
    r.anchorY = interpolateScalar(a.anchorY,b.anchorY,t);
    r.opacity = std::clamp(interpolateScalar(a.opacity,b.opacity,t), 0.0, 1.0);
    r.cropLeft = interpolateScalar(a.cropLeft,b.cropLeft,t);
    r.cropRight = interpolateScalar(a.cropRight,b.cropRight,t);
    r.cropTop = interpolateScalar(a.cropTop,b.cropTop,t);
    r.cropBottom = interpolateScalar(a.cropBottom,b.cropBottom,t);
    r.cornerRadius = interpolateScalar(a.cornerRadius,b.cornerRadius,t);
    r.shadowOpacity = interpolateScalar(a.shadowOpacity,b.shadowOpacity,t);
    r.shadowAngleDeg = interpolateScalar(a.shadowAngleDeg,b.shadowAngleDeg,t);
    r.shadowDistance = interpolateScalar(a.shadowDistance,b.shadowDistance,t);
    r.shadowSoftness = interpolateScalar(a.shadowSoftness,b.shadowSoftness,t);
    r.strokeEnabled = (t < 0.5) ? a.strokeEnabled : b.strokeEnabled;
    r.strokeWidth = interpolateScalar(a.strokeWidth,b.strokeWidth,t);
    auto color = [t](Pixel a, Pixel b) {
        return Pixel{std::clamp(interpolateScalar(a.r,b.r,t),0.0,1.0),std::clamp(interpolateScalar(a.g,b.g,t),0.0,1.0),
                     std::clamp(interpolateScalar(a.b,b.b,t),0.0,1.0),std::clamp(interpolateScalar(a.a,b.a,t),0.0,1.0)};
    };
    r.strokeColor1 = color(a.strokeColor1,b.strokeColor1);
    r.strokeColor2 = color(a.strokeColor2,b.strokeColor2);
    r.strokeGradientAngleDeg = interpolateScalar(a.strokeGradientAngleDeg,b.strokeGradientAngleDeg,t);
    r.strokeGradientPhaseOffset = interpolateScalar(a.strokeGradientPhaseOffset,b.strokeGradientPhaseOffset,t);
    r.glowEnabled = (t < 0.5) ? a.glowEnabled : b.glowEnabled;
    r.glowAmount = interpolateScalar(a.glowAmount,b.glowAmount,t);
    r.glowRadius = interpolateScalar(a.glowRadius,b.glowRadius,t);
    return r;
}

CpuRenderPlan plan(const RendererTransformState& t, int srcW, int srcH) {
    CpuRenderPlan p;
    p.srcW = srcW;
    p.srcH = srcH;
    // Reject non-finite/corrupted host state at the plan boundary before any
    // coordinate math or integer conversion. Values outside the visible frame
    // are otherwise legal (including anticipation and negative scale).
    for (double v : {t.positionX, t.positionY, t.scaleX, t.scaleY,
                     t.rotationDeg, t.anchorX, t.anchorY, t.opacity,
                     t.cropLeft, t.cropRight, t.cropTop, t.cropBottom, t.cornerRadius,
                     t.shadowOpacity, t.shadowAngleDeg, t.shadowDistance, t.shadowSoftness,
                     t.strokeWidth, t.strokeGradientAngleDeg, t.strokeGradientPhaseOffset,
                     t.strokeColor1.r, t.strokeColor1.g, t.strokeColor1.b, t.strokeColor1.a,
                     t.strokeColor2.r, t.strokeColor2.g, t.strokeColor2.b, t.strokeColor2.a,
                     t.glowAmount, t.glowRadius}) {
        if (!std::isfinite(v)) { p.fullyTransparent = true; return p; }
    }
    if (srcW <= 0 || srcH <= 0) { p.fullyTransparent = true; return p; }
    p.opacity = std::clamp(t.opacity, 0.0, 1.0);
    p.fullyTransparent = p.opacity <= 0.0;
    p.invScaleX = 1.0 / safeScale(t.scaleX);
    p.invScaleY = 1.0 / safeScale(t.scaleY);
    double rad = t.rotationDeg * 3.14159265358979323846 / 180.0;
    if (!std::isfinite(rad)) rad = t.rotationDeg * (3.14159265358979323846 / 180.0);
    p.cosR = std::cos(rad);
    p.sinR = std::sin(rad);
    p.anchorX = t.anchorX;
    p.anchorY = t.anchorY;
    p.translateX = t.positionX;
    p.translateY = t.positionY;

    // Crop calculation
    const double cl = std::clamp(t.cropLeft, 0.0, 1.0);
    const double cr = std::clamp(t.cropRight, 0.0, 1.0);
    const double ct = std::clamp(t.cropTop, 0.0, 1.0);
    const double cb = std::clamp(t.cropBottom, 0.0, 1.0);
    const double crad = std::clamp(t.cornerRadius, 0.0, 1.0);

    p.hasCropMask = (cl > 0.0 || cr > 0.0 || ct > 0.0 || cb > 0.0 || crad > 0.0);
    p.cropMinX = cl * srcW;
    p.cropMaxX = (1.0 - cr) * srcW;
    p.cropMinY = ct * srcH;
    p.cropMaxY = (1.0 - cb) * srcH;

    const double cropW = p.cropMaxX - p.cropMinX;
    const double cropH = p.cropMaxY - p.cropMinY;

    if (cropW <= 0.0 || cropH <= 0.0) {
        p.fullyTransparent = true;
    } else {
        p.cropCenterX = 0.5 * (p.cropMinX + p.cropMaxX);
        p.cropCenterY = 0.5 * (p.cropMinY + p.cropMaxY);
        const double maxRadius = 0.5 * std::min(cropW, cropH);
        p.cornerRadiusPx = crad * maxRadius;
        p.cropHalfInnerW = std::max(0.0, 0.5 * cropW - p.cornerRadiusPx);
        p.cropHalfInnerH = std::max(0.0, 0.5 * cropH - p.cornerRadiusPx);
    }

    // Shadow calculation
    p.shadowOpacity = std::clamp(t.shadowOpacity, 0.0, 1.0);
    p.shadowSoftnessPx = std::max(0.0, t.shadowSoftness);
    p.hasShadow = (p.shadowOpacity > 0.0 && p.opacity > 0.0);
    if (p.hasShadow) {
        double radShadow = t.shadowAngleDeg * 3.14159265358979323846 / 180.0;
        if (!std::isfinite(radShadow)) radShadow = t.shadowAngleDeg * (3.14159265358979323846 / 180.0);
        p.shadowOffsetX = std::cos(radShadow) * t.shadowDistance;
        p.shadowOffsetY = std::sin(radShadow) * t.shadowDistance;
    }

    // Stroke & Glow calculation
    p.strokeEnabled = t.strokeEnabled;
    p.strokeWidthPx = t.strokeWidth;
    const auto unitColor=[](Pixel c){
        return Pixel{std::clamp(c.r,0.0,1.0),std::clamp(c.g,0.0,1.0),
                     std::clamp(c.b,0.0,1.0),std::clamp(c.a,0.0,1.0)};
    };
    p.strokeColor1 = unitColor(t.strokeColor1);
    p.strokeColor2 = unitColor(t.strokeColor2);
    p.strokeGradientPhaseOffset = t.strokeGradientPhaseOffset;
    double gradientRadians=t.strokeGradientAngleDeg*3.14159265358979323846/180.0;
    if (!std::isfinite(gradientRadians)) gradientRadians=t.strokeGradientAngleDeg*(3.14159265358979323846/180.0);
    p.strokeGradientDx=std::cos(gradientRadians);
    p.strokeGradientDy=std::sin(gradientRadians);
    p.hasStroke = p.strokeEnabled && p.strokeWidthPx > 0.0;

    p.glowEnabled = t.glowEnabled;
    p.glowAmount = t.glowAmount;
    p.glowRadiusPx = t.glowRadius;
    p.hasGlow = p.glowEnabled && p.glowAmount > 0.0;

    p.identityTransform =
        (!p.hasCropMask && !p.hasShadow && !p.hasStroke && !p.hasGlow &&
         std::abs(t.positionX - t.anchorX) < 1e-9 &&
         std::abs(t.positionY - t.anchorY) < 1e-9 &&
         std::abs(t.scaleX - 1.0) < 1e-9 && std::abs(t.scaleY - 1.0) < 1e-9 &&
         std::abs(t.rotationDeg) < 1e-9);
    return p;
}

namespace {

Pixel lerp(Pixel a, Pixel b, double f) {
    Pixel r;
    r.r = a.r + (b.r - a.r) * f;
    r.g = a.g + (b.g - a.g) * f;
    r.b = a.b + (b.b - a.b) * f;
    r.a = a.a + (b.a - a.a) * f;
    return r;
}

Pixel transparent() { return Pixel{}; }

// Check floating-point coordinates *before* floor-to-int, not afterwards.
// Huge finite points, scales close to zero and overshoot can otherwise exceed
// the representable int range. The one-pixel fringe participates in bilinear
// interpolation against the zero-padded source.
bool canSample(const CpuRenderPlan& p, double x, double y) {
    return std::isfinite(x) && std::isfinite(y) &&
           x > -1.0 && y > -1.0 && x < p.srcW && y < p.srcH;
}

double evalCropMaskAlpha(const CpuRenderPlan& p, double sx, double sy) {
    if (!p.hasCropMask) return 1.0;
    if (!std::isfinite(sx) || !std::isfinite(sy)) return 0.0;
    const double px = std::abs(sx - p.cropCenterX) - p.cropHalfInnerW;
    const double py = std::abs(sy - p.cropCenterY) - p.cropHalfInnerH;
    const double dx = std::max(px, 0.0);
    const double dy = std::max(py, 0.0);
    const double distOut = std::sqrt(dx * dx + dy * dy);
    const double distIn = std::min(std::max(px, py), 0.0);
    const double sdf = distOut + distIn - p.cornerRadiusPx;
    return std::clamp(0.5 - sdf, 0.0, 1.0);
}

double sampleTransformedAlphaAt(const CpuRenderPlan& p, Sampler sampler, void* user, double px, double py) {
    double sx = px;
    double sy = py;
    if (!p.identityTransform) {
        double dx = px - p.translateX;
        double dy = py - p.translateY;
        double rx = p.cosR * dx + p.sinR * dy;
        double ry = -p.sinR * dx + p.cosR * dy;
        sx = rx * p.invScaleX + p.anchorX;
        sy = ry * p.invScaleY + p.anchorY;
    }
    double a = 0.0;
    if (canSample(p, sx, sy)) {
        const int x0 = static_cast<int>(std::floor(sx));
        const int y0 = static_cast<int>(std::floor(sy));
        const int x1 = x0 + 1;
        const int y1 = y0 + 1;
        const double fx = sx - x0;
        const double fy = sy - y0;
        double a00 = (x0 >= 0 && x0 < p.srcW && y0 >= 0 && y0 < p.srcH) ? sampler(user, x0, y0).a : 0.0;
        double a10 = (x1 >= 0 && x1 < p.srcW && y0 >= 0 && y0 < p.srcH) ? sampler(user, x1, y0).a : 0.0;
        double a01 = (x0 >= 0 && x0 < p.srcW && y1 >= 0 && y1 < p.srcH) ? sampler(user, x0, y1).a : 0.0;
        double a11 = (x1 >= 0 && x1 < p.srcW && y1 >= 0 && y1 < p.srcH) ? sampler(user, x1, y1).a : 0.0;
        double topA = a00 + (a10 - a00) * fx;
        double botA = a01 + (a11 - a01) * fx;
        a = topA + (botA - topA) * fy;
    }
    return a * evalCropMaskAlpha(p, sx, sy) * p.opacity;
}

}  // namespace

// Content and legacy shadow calculation shared by both direct rendering and
// shutter accumulation. Keep operation order unchanged for saved animations.
static Pixel renderContentPixel(const CpuRenderPlan& p, Sampler sampler, void* user,
                                int x, int y) {
    Pixel result = transparent();
    double sx = static_cast<double>(x);
    double sy = static_cast<double>(y);
    if (!p.identityTransform) {
        // Inverse of forward map out = R(theta)*((s-anchor)*scale) + position.
        // Solve for source s. R(-theta) = [cos, sin; -sin, cos]. Deterministic;
        // out-of-bounds => transparent (no edge smear).
        double dx = x - p.translateX;
        double dy = y - p.translateY;
        double rx = p.cosR * dx + p.sinR * dy;
        double ry = -p.sinR * dx + p.cosR * dy;
        sx = rx * p.invScaleX + p.anchorX;
        sy = ry * p.invScaleY + p.anchorY;

        if (canSample(p, sx, sy)) {
            const int x0 = static_cast<int>(std::floor(sx));
            const int y0 = static_cast<int>(std::floor(sy));
            const int x1 = x0 + 1;
            const int y1 = y0 + 1;
            const double fx = sx - x0;
            const double fy = sy - y0;
            Pixel p00 = (x0 >= 0 && x0 < p.srcW && y0 >= 0 && y0 < p.srcH) ? sampler(user, x0, y0) : transparent();
            Pixel p10 = (x1 >= 0 && x1 < p.srcW && y0 >= 0 && y0 < p.srcH) ? sampler(user, x1, y0) : transparent();
            Pixel p01 = (x0 >= 0 && x0 < p.srcW && y1 >= 0 && y1 < p.srcH) ? sampler(user, x0, y1) : transparent();
            Pixel p11 = (x1 >= 0 && x1 < p.srcW && y1 >= 0 && y1 < p.srcH) ? sampler(user, x1, y1) : transparent();
            Pixel top = lerp(p00, p10, fx);
            Pixel bot = lerp(p01, p11, fx);
            result = lerp(top, bot, fy);
        }
    } else if (x >= 0 && x < p.srcW && y >= 0 && y < p.srcH) {
        result = sampler(user, x, y);
    }

    // Apply crop and rounded rectangle mask alpha.
    const double maskAlpha = evalCropMaskAlpha(p, sx, sy);
    const double effectiveOpacity = p.opacity * maskAlpha;

    // Premultiplied-alpha opacity (handoff 3).
    result.r *= effectiveOpacity;
    result.g *= effectiveOpacity;
    result.b *= effectiveOpacity;
    result.a *= effectiveOpacity;

    // Composite drop shadow behind content
    if (p.hasShadow && result.a != 1.0) {
        double shadowAlphaSum = 0.0;
        const double shadowPx = static_cast<double>(x) - p.shadowOffsetX;
        const double shadowPy = static_cast<double>(y) - p.shadowOffsetY;
        if (p.shadowSoftnessPx <= 0.0) {
            shadowAlphaSum = sampleTransformedAlphaAt(p, sampler, user, shadowPx, shadowPy);
        } else {
            const int radius = static_cast<int>(std::clamp(std::ceil(p.shadowSoftnessPx),0.0,5.0));
            int sampleCount = 0;
            for (int dy = -radius; dy <= radius; ++dy) {
                for (int dx = -radius; dx <= radius; ++dx) {
                    shadowAlphaSum += sampleTransformedAlphaAt(p, sampler, user, shadowPx + dx, shadowPy + dy);
                    sampleCount++;
                }
            }
            if (sampleCount > 0) shadowAlphaSum /= sampleCount;
        }
        const double shadowAlpha = std::clamp(shadowAlphaSum * p.shadowOpacity, 0.0, 1.0);
        // Porter-Duff Over: result (content) over shadow (black with shadowAlpha)
        const double invContentA = 1.0 - result.a;
        result.r += 0.0 * invContentA;
        result.g += 0.0 * invContentA;
        result.b += 0.0 * invContentA;
        result.a += shadowAlpha * invContentA;
    }

    return result;
}

static inline void storePixel(Pixel& target, const Pixel& value, bool accumulate) {
    if (accumulate) {
        target.r += value.r; target.g += value.g;
        target.b += value.b; target.a += value.a;
    } else target = value;
}

static void renderContentRows(const CpuRenderPlan& p, Sampler sampler, void* user,
            int outW, int firstRow, int endRow, Pixel* out, bool accumulate = false) {
    for (int y = firstRow; y < endRow; ++y)
        for (int x = 0; x < outW; ++x)
            storePixel(out[static_cast<size_t>(y) * outW + x],
                       renderContentPixel(p, sampler, user, x, y), accumulate);
}

namespace {
Pixel over(Pixel front, Pixel back) {
    const double inv=1.0-front.a;
    return {front.r+back.r*inv,front.g+back.g*inv,front.b+back.b*inv,front.a+back.a*inv};
}

// Zero-padded separable box filter, O(width*height), independent of radius.
std::vector<double> blurAlpha(const Pixel* pixels,int w,int h,int radius) {
    std::vector<double> horizontal(static_cast<size_t>(w)*h), result(horizontal.size());
    const double divisor=2.0*radius+1;
    for(int y=0;y<h;++y){
        double sum=0;
        for(int x=0;x<=std::min(radius,w-1);++x)sum+=pixels[y*w+x].a;
        for(int x=0;x<w;++x){
            horizontal[y*w+x]=sum/divisor;
            if(x-radius>=0)sum-=pixels[y*w+x-radius].a;
            if(x+radius+1<w)sum+=pixels[y*w+x+radius+1].a;
        }
    }
    for(int x=0;x<w;++x){
        double sum=0;
        for(int y=0;y<=std::min(radius,h-1);++y)sum+=horizontal[y*w+x];
        for(int y=0;y<h;++y){
            result[y*w+x]=std::max(0.0,sum/divisor);
            if(y-radius>=0)sum-=horizontal[(y-radius)*w+x];
            if(y+radius+1<h)sum+=horizontal[(y+radius+1)*w+x];
        }
    }
    return result;
}

Pixel strokeAt(const CpuRenderPlan& p,double x,double y) {
    const double dx=x-p.translateX, dy=y-p.translateY;
    const double sx=(p.cosR*dx+p.sinR*dy)*p.invScaleX+p.anchorX;
    const double sy=(-p.sinR*dx+p.cosR*dy)*p.invScaleY+p.anchorY;
    if(!std::isfinite(sx)||!std::isfinite(sy))return {};
    const double px=std::abs(sx-p.cropCenterX)-p.cropHalfInnerW;
    const double py=std::abs(sy-p.cropCenterY)-p.cropHalfInnerH;
    const double distance=std::hypot(std::max(px,0.0),std::max(py,0.0))+
                          std::min(std::max(px,py),0.0)-p.cornerRadiusPx;
    const double coverage=std::clamp(p.strokeWidthPx+0.5-std::abs(distance),0.0,1.0);
    if(coverage<=0.0)return {};
    const double extent=std::max(1.0,std::abs(p.strokeGradientDx)*(p.cropMaxX-p.cropMinX)+
                                    std::abs(p.strokeGradientDy)*(p.cropMaxY-p.cropMinY));
    double mix=std::clamp(0.5+((sx-p.cropCenterX)*p.strokeGradientDx+
                              (sy-p.cropCenterY)*p.strokeGradientDy)/extent,0.0,1.0);
    if(!std::isfinite(mix))return {};
    if(p.strokeGradientPhaseOffset!=0){mix+=p.strokeGradientPhaseOffset;mix-=std::floor(mix);}
    if(!std::isfinite(mix))return {};
    Pixel color=lerp(p.strokeColor1,p.strokeColor2,mix);
    const double alpha=std::clamp(color.a,0.0,1.0)*coverage*p.opacity;
    return {std::clamp(color.r,0.0,1.0)*alpha,std::clamp(color.g,0.0,1.0)*alpha,
            std::clamp(color.b,0.0,1.0)*alpha,alpha};
}
}

bool renderRows(const CpuRenderPlan& p, Sampler sampler, void* user,
            int outW,int outH,int firstRow,int rowCount,Pixel* out,bool accumulate) {
    if(outW<=0||outH<=0||!out||!sampler||firstRow<0||firstRow>outH||
       rowCount<0||rowCount>outH-firstRow)return false;
    if(p.hasGlow&&(accumulate||firstRow!=0||rowCount!=outH))return false;
    const int endRow=firstRow+rowCount;
    if(p.srcW<=0||p.srcH<=0||p.fullyTransparent){
        if(!accumulate)std::fill(out+static_cast<size_t>(firstRow)*outW,
                  out+static_cast<size_t>(endRow)*outW,Pixel{});return true;
    }
    if(!p.hasStroke&&!p.hasGlow){renderContentRows(p,sampler,user,outW,firstRow,endRow,out,accumulate);return true;}
    CpuRenderPlan content=p;content.hasShadow=false;
    if(p.hasGlow)renderContentRows(content,sampler,user,outW,firstRow,endRow,out);
    std::vector<double> glow;
    if(p.hasGlow){
        const int radius=static_cast<int>(std::clamp(std::ceil(p.glowRadiusPx),0.0,
                                                   static_cast<double>(std::max(outW,outH))));
        glow=blurAlpha(out,outW,outH,radius);
    }
    for(int y=firstRow;y<endRow;++y)for(int x=0;x<outW;++x){
        const size_t index=static_cast<size_t>(y)*outW+x;
        const Pixel foreground=p.hasGlow?out[index]:renderContentPixel(content,sampler,user,x,y);
        // A fully opaque premultiplied sample hides every background layer.
        // Still accumulate this sample for multi-sample shutter renders.
        if(foreground.a==1.0){storePixel(out[index],foreground,accumulate);continue;}
        Pixel background;
        if(p.hasShadow){
            const int radius=static_cast<int>(std::clamp(std::ceil(p.shadowSoftnessPx),0.0,5.0));
            double sum=0;
            for(int dy=-radius;dy<=radius;++dy)for(int dx=-radius;dx<=radius;++dx)
                sum+=sampleTransformedAlphaAt(p,sampler,user,x-p.shadowOffsetX+dx,y-p.shadowOffsetY+dy);
            background.a=std::clamp(sum/((2*radius+1)*(2*radius+1))*p.shadowOpacity,0.0,1.0);
        }
        if(p.hasGlow){double alpha=std::clamp(glow[index]*p.glowAmount,0.0,1.0);background=over({alpha,alpha,alpha,alpha},background);}
        if(p.hasStroke)background=over(strokeAt(p,x,y),background);
        storePixel(out[index],over(foreground,background),accumulate);
    }
    return true;
}

void render(const CpuRenderPlan& p, Sampler sampler, void* user,
            int outW,int outH,Pixel* out) {
    (void)renderRows(p,sampler,user,outW,outH,0,outH,out);
}

}  // namespace statemotion
