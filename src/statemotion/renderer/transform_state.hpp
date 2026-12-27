#ifndef STATEMOTION_TRANSFORM_STATE_HPP
#define STATEMOTION_TRANSFORM_STATE_HPP

#include <algorithm>
#include <cmath>

namespace statemotion {

// Canonical StateMotion transform (resolution-independent, internal math model).
// Position/anchor are normalized top-left [0,1] (0,0 = top-left, 1,1 = bottom-right).
// scale is a multiplier (1.0 == 100%). rotationRadians is the internal rotation unit.
// opacity is [0,1]. This is the model the native adapter produces, the progress
// engine interpolates, and the renderer boundary converts to pixels+degrees.
struct TransformState {
    double positionNormX = 0.0;
    double positionNormY = 0.0;
    double scaleX = 1.0;
    double scaleY = 1.0;
    double rotationRadians = 0.0;
    double anchorNormX = 0.0;
    double anchorNormY = 0.0;
    double opacity = 1.0;
};

// Exact endpoints and stable interpolation for finite values even when
// b-a overflows (e.g. opposite-sign off-screen positions). Keep the original
// formula for normal magnitudes and extrapolation so saved motions are stable.
inline double interpolateScalar(double a,double b,double t) {
    if (t == 0.0) return a;
    if (t == 1.0) return b;
    const double delta=b-a;
    if (!std::isfinite(delta) && std::isfinite(a) && std::isfinite(b) &&
        t > 0.0 && t < 1.0)
        return (1.0-t)*a+t*b;
    return a+delta*t;
}

// Interpolate the full canonical transform; eased progress may overshoot.
inline TransformState interpolateCanonical(const TransformState& a, const TransformState& b, double p) {
    double t = std::isfinite(p) ? p : 0.0;
    TransformState r;
    r.positionNormX = interpolateScalar(a.positionNormX,b.positionNormX,t);
    r.positionNormY = interpolateScalar(a.positionNormY,b.positionNormY,t);
    r.scaleX = interpolateScalar(a.scaleX,b.scaleX,t);
    r.scaleY = interpolateScalar(a.scaleY,b.scaleY,t);
    r.rotationRadians = interpolateScalar(a.rotationRadians,b.rotationRadians,t);
    r.anchorNormX = interpolateScalar(a.anchorNormX,b.anchorNormX,t);
    r.anchorNormY = interpolateScalar(a.anchorNormY,b.anchorNormY,t);
    r.opacity = std::clamp(interpolateScalar(a.opacity,b.opacity,t), 0.0, 1.0);
    return r;
}

}  // namespace statemotion

#endif  // STATEMOTION_TRANSFORM_STATE_HPP
