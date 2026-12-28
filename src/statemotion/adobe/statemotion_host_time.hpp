#ifndef STATEMOTION_HOST_TIME_HPP
#define STATEMOTION_HOST_TIME_HPP

#include "progress_engine.h"  // ProgressInput, ids::*
#include <array>
#include <cstdint>
#include <limits>

namespace statemotion { namespace host {

// A reversed or time-remapped source can report a negative time step.
// The shutter covers a positive, centered interval in either direction,
// and a zero (held frame) or invalid timebase means no temporal interval.
inline double shutterDurationSeconds(bool enabled, long timeStep, std::int64_t timeScale,
                                     double angleDegrees) noexcept {
    if (!enabled || timeScale <= 0 || !std::isfinite(angleDegrees)) return 0.0;
    const double angle = std::clamp(angleDegrees, 0.0, 720.0);
    return std::abs(static_cast<double>(timeStep)) / static_cast<double>(timeScale) * (angle / 360.0);
}


// SDK checkout times and step are signed 32-bit integers; time scale is
// unsigned 32-bit. Refine the timebase as
// much as safely possible so even a one-tick frame can be sampled at
// subframe times. Do not wrap, extrapolate outside the visible timeline,
// or assume the host can represent arbitrary double-valued times.
struct ManualCheckoutTimes {
    std::array<std::int32_t,64> time{};
    std::int32_t step=0, current=0;
    std::uint32_t scale=0;
    int count=0;
};
inline ManualCheckoutTimes buildManualCheckoutTimes(long current, long total, long step,
                       std::int64_t scale, double shutterSeconds, int samples) noexcept {
    ManualCheckoutTimes result;
    if(scale<=0||total<=0||samples<2||samples>64||
       !std::isfinite(shutterSeconds)||shutterSeconds<=0)return result;
    const double limit=static_cast<double>((std::numeric_limits<std::int32_t>::max)());
    const double scaleLimit=static_cast<double>((std::numeric_limits<std::uint32_t>::max)());
    const double largestTime=std::max({std::abs(static_cast<double>(current)),
          static_cast<double>(total),std::abs(static_cast<double>(step))});
    if(largestTime>limit||static_cast<double>(scale)>scaleLimit)return result;
    // Preserve refinement for all previously representable timebases. A
    // legal unsigned scale above INT32_MAX cannot be doubled safely.
    const double factor=static_cast<double>(scale)>limit?1.0:
        std::min(1024.0,std::floor(limit/std::max(largestTime,static_cast<double>(scale))));
    if(factor<1)return result;
    result.step=static_cast<std::int32_t>(static_cast<double>(step)*factor);
    result.scale=static_cast<std::uint32_t>(static_cast<double>(scale)*factor);
    result.current=static_cast<std::int32_t>(static_cast<double>(current)*factor);
    for(int i=0;i<samples;++i){
        const double offset=(static_cast<double>(i)/(samples-1)-.5)*shutterSeconds;
        const double ticks=std::clamp(static_cast<double>(current)+offset*scale,0.0,static_cast<double>(total));
        result.time[i]=static_cast<std::int32_t>(std::round(ticks*factor));
    }
    result.count=samples;return result;
}

// The optional SDK callbacks must both be available before borrowing any
// parameter. If all requested times equal the caller's current snapshot,
// no host checkout is required. Invalid counts cannot pass this guard.
inline bool manualCheckoutAvailable(const ManualCheckoutTimes& times,
                                    bool hasCheckout, bool hasCheckin) noexcept {
    if(times.count<0 || times.count>static_cast<int>(times.time.size()))return false;
    for(int i=0;i<times.count;++i)
        if(times.time[i]!=times.current)return hasCheckout&&hasCheckin;
    return true;
}

// Convert Premiere clip-local layer timing (PF_InData: current_time, total_time,
// time_scale; all in the same time_scale units) into the host-independent
// ProgressInput seconds model. Research 006 verifies current_time/total_time are
// clip-local layer time in Premiere, so this is the visible clip timeline for the
// supported footage/still workflow. The progress engine owns all alignment/mode
// semantics; this adapter only converts units. Native Manual Progress is 0..100.
inline ProgressInput buildProgressInput(long current_time, long total_time, std::int64_t time_scale,
                                        ids::ProgressMode mode, ids::AlignmentMode alignment,
                                        double durationSeconds, double delaySeconds,
                                        double manualProgressNative,
                                        EasingMode easing = EasingMode::EASE_IN_OUT,
                                        EasingCurve curve = {}) {
    ProgressInput in;
    const double scale = (time_scale > 0) ? static_cast<double>(time_scale) : 1.0;
    in.visibleElapsedSeconds = static_cast<double>(current_time) / scale;
    in.visibleDurationSeconds = static_cast<double>(total_time) / scale;
    in.transitionDurationSeconds = durationSeconds;
    in.delaySeconds = delaySeconds;
    in.alignment = alignment;
    in.mode = mode;
    in.manualProgress = (manualProgressNative < 0.0)   ? 0.0
                        : (manualProgressNative > 100.0) ? 1.0
                                                        : manualProgressNative / 100.0;
    // Ignored by the progress engine unless mode == Manual.
    in.easing = static_cast<EasingMode>(static_cast<int>(easing));
    in.curve = curve;
    return in;
}

}  // namespace host
}  // namespace statemotion

#endif  // STATEMOTION_HOST_TIME_HPP
