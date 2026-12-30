#ifndef NOMINMAX
#define NOMINMAX
#endif
// StateMotion native effect - entry point and CPU transform render.
//
// Registers the "StateMotion" effect with the permanent match name and its 72
// parameters (progress, transform, crop, shadow). Render() reads native params
// via disk-ID adapters, builds canonical A/B states, evaluates progress from
// clip-local host time, interpolates, converts to renderer units, and
// rasterizes through the existing verified CPU transform renderer.

#include <cstdio>
#include <cstring>
#include <new>
#include <vector>

#include "statemotion_effect.h"
#include "statemotion_host_flags.h"
#include "statemotion_point_default.hpp"
#include "statemotion_world_pixels.hpp"
#include "statemotion_host_pixel_format.hpp"
#include "statemotion_host_diagnostic.hpp"
#include "statemotion_commercial_gate.hpp"
#include "../renderer/frame_render.hpp"
#include "../renderer/opencl_render.hpp"
#include "../renderer/cuda_render.hpp"

// Minimal error-propagation macro: run the call and return on the first error.
#define SM_ERR(x)                    \
    do {                             \
        err = (x);                   \
        if (err != PF_Err_NONE)      \
            return err;              \
    } while (0)

static PF_Err
About(
    PF_InData   *in_data,
    PF_OutData  *out_data,
    PF_ParamDef *params[],
    PF_LayerDef *output)
{
    if (!out_data) return PF_Err_BAD_CALLBACK_PARAM;
    (void)in_data;
    (void)params;
    (void)output;

    std::snprintf(
        out_data->return_msg, sizeof(out_data->return_msg),
        "%s v%d.%d.%d\r%s\r%s",
        STR(StrID_Name),
        STATEMOTION_MAJOR_VERSION,
        STATEMOTION_MINOR_VERSION,
        STATEMOTION_BUG_VERSION,
        STR(StrID_Description),
#if defined(STATEMOTION_COMMERCIAL_LICENSE)
        "Commercial licensing enabled");
#else
        "Development build - not for commercial distribution");
#endif

    return PF_Err_NONE;
}

static PF_Err
GlobalSetup(
    PF_InData   *in_data,
    PF_OutData  *out_data,
    PF_ParamDef *params[],
    PF_LayerDef *output)
{
    if (!out_data) return PF_Err_BAD_CALLBACK_PARAM;
    out_data->my_version = PF_VERSION(
        STATEMOTION_MAJOR_VERSION,
        STATEMOTION_MINOR_VERSION,
        STATEMOTION_BUG_VERSION,
        STATEMOTION_STAGE_VERSION,
        STATEMOTION_BUILD_VERSION);

    statemotion::licensing::initializeCommercialGate();

    // A/B progress and gradient phase vary with elapsed time even when the
    // source is a still and every parameter has a constant value. Advertise
    // this dependency during discovery/setup so cached static input cannot
    // suppress a subsequent animation frame. No deep-world/GPU flag is set.
    static_assert(STATEMOTION_GLOBAL_OUTFLAGS == (PF_OutFlag_NON_PARAM_VARY | PF_OutFlag_WIDE_TIME_INPUT),
                  "PiPL and Adobe SDK outflag mismatch");
    // WIDE_TIME_INPUT also invalidates neighboring render caches after a
    // keyframed Manual Progress sample changes.
    out_data->out_flags = PF_OutFlag_NON_PARAM_VARY | PF_OutFlag_WIDE_TIME_INPUT;

    return statemotion::hostformat::registerPremiereFormats(in_data);
}

static PF_Err
registerStateMotionParameters(
    PF_InData *in_data)
{
    PF_Err err = PF_Err_NONE;

    const auto &bindings = statemotion::contract::kBindings;
    const int count = static_cast<int>(
        sizeof(bindings) / sizeof(bindings[0]));

    for (int i = 0; i < count; ++i) {
        const auto &b = bindings[i];

        // Persistent identity is disk ID + native type + match name. Runtime
        // index (i+1, after the input layer at 0) is local only.
        const int diskId = b.diskId;

        PF_ParamDef def;
        AEFX_CLR_STRUCT(def);

        PF_STRCPY(def.name, b.wireName);
        def.uu.id = diskId;

        // Static params cannot vary over time in Phase 0.1; only manualProgress
        // is keyframeable. Old projects receive oldProjectDefault via the
        // USE_VALUE_FOR_OLD_PROJECTS mechanism (value field), while new projects
        // receive the contract default (dephault field).
        const bool keyframeable = (b.timeVariance[0] == 'k'); // "keyframeable"
        const PF_ParamFlags timeFlag =
            keyframeable ? static_cast<PF_ParamFlags>(0)
                         : PF_ParamFlag_CANNOT_TIME_VARY;
        const PF_ParamFlags oldFlag = PF_ParamFlag_USE_VALUE_FOR_OLD_PROJECTS;
        const bool hidden = (b.stateOwnership[0] == 'm'); // "metadata"
        if (hidden) {
            def.ui_flags = PF_PUI_INVISIBLE;
        }

        const char *nativeType = b.nativeType;

        if (::strcmp(nativeType, "FLOAT_SLIDER") == 0) {
            def.param_type = PF_Param_FLOAT_SLIDER;
            def.flags = static_cast<PF_ParamFlags>(timeFlag | oldFlag);
            def.u.fs_d.valid_min = static_cast<PF_FpShort>(b.validMin);
            def.u.fs_d.valid_max = static_cast<PF_FpShort>(b.validMax);
            def.u.fs_d.slider_min = static_cast<PF_FpShort>(b.uiMin);
            def.u.fs_d.slider_max = static_cast<PF_FpShort>(b.uiMax);
            // OLD-project value, NEW-project default.
            def.u.fs_d.value = static_cast<PF_FpLong>(b.oldDefaultNum);
            def.u.fs_d.dephault = static_cast<PF_FpShort>(b.defaultNum);
            def.u.fs_d.precision = static_cast<A_short>(b.precision);
            const bool percent = (::strstr(b.logicalId, "scale") != nullptr) ||
                                 (::strstr(b.logicalId, "opacity") != nullptr) ||
                                 b.diskId == statemotion::ids::kTransitionAnticipation ||
                                 b.diskId == statemotion::ids::kTransitionOvershoot;
            def.u.fs_d.display_flags = percent
                ? PF_ValueDisplayFlag_PERCENT
                : PF_ValueDisplayFlag_NONE;
        } else if (::strcmp(nativeType, "POPUP") == 0) {
            def.param_type = PF_Param_POPUP;
            def.flags = static_cast<PF_ParamFlags>(timeFlag | oldFlag);
            // Choice labels follow the permanent enum numeric order.
            const char *items = "";
            if (::strcmp(b.enumRef, "ProgressMode") == 0) {
                items = "AToB|BToA|AToBToA|BToAToB|HoldA|HoldB|Manual";
            } else if (::strcmp(b.enumRef, "AlignmentMode") == 0) {
                items = "ClipStart|ClipEnd|EntireClip";
            } else if (::strcmp(b.enumRef, "EasingMode") == 0) {
                items = "Linear|EaseIn|EaseOut|EaseInOut|Custom|Spring|Bounce";
            }
            def.u.pd.num_choices = static_cast<A_short>(b.enumCount);
            def.u.pd.dephault = static_cast<A_short>(statemotion::native::popupDefault(static_cast<int>(b.defaultNum)));
            def.u.pd.value = static_cast<PF_ParamValue>(b.oldDefaultNum);
            def.u.pd.u.namesptr = items;
        } else if (::strcmp(nativeType, "ANGLE") == 0) {
            def.param_type = PF_Param_ANGLE;
            def.flags = static_cast<PF_ParamFlags>(timeFlag | oldFlag);
            const double deg = statemotion::native::angleDefaultDegrees(b.defaultNum);
            def.u.ad.dephault = static_cast<PF_Fixed>(deg * 65536.0);
            def.u.ad.value = static_cast<PF_Fixed>(b.oldDefaultNum * 65536.0);
        } else if (::strcmp(nativeType, "POINT") == 0) {
            def.param_type = PF_Param_POINT;
            def.flags = static_cast<PF_ParamFlags>(timeFlag | oldFlag);
            // Per the official Adobe SDK (PF_PointDef): point dephaults are
            // percentages (0-100, origin top-left), fixed-point 16.16.
            // "frameCenter" / "sourceCenter" both resolve to 50%,50% via the
            // shared, test-guarded conversion in statemotion_point_default.hpp.
            const auto center = statemotion::point::resolvePointCenter();
            const PF_Fixed fx = static_cast<PF_Fixed>(
                statemotion::point::percentToFixed16_16(center.x));
            const PF_Fixed fy = static_cast<PF_Fixed>(
                statemotion::point::percentToFixed16_16(center.y));
            def.u.td.x_value = def.u.td.x_dephault = fx;
            def.u.td.y_value = def.u.td.y_dephault = fy;
            // StateMotion presets intentionally position clips outside the
            // visible frame; pivots may also be outside the source bounds.
            // The saved point IDs, defaults and native type stay unchanged.
            def.u.td.restrict_bounds = FALSE;
        } else if (::strcmp(nativeType, "CHECKBOX") == 0) {
            def.param_type = PF_Param_CHECKBOX;
            def.flags = static_cast<PF_ParamFlags>(timeFlag | oldFlag);
            def.u.bd.dephault = b.defaultNum > 0.5 ? TRUE : FALSE;
            def.u.bd.value = b.oldDefaultNum > 0.5 ? TRUE : FALSE;
            def.u.bd.u.nameptr = b.wireName;
        } else if (::strcmp(nativeType, "COLOR") == 0) {
            def.param_type = PF_Param_COLOR;
            def.flags = static_cast<PF_ParamFlags>(timeFlag | oldFlag);
            // Default is string, handled gracefully via white color fallback
            def.u.cd.dephault = {255, 255, 255, 255};
            def.u.cd.value = {255, 255, 255, 255};
        } else {
            // Unknown native type from the contract: fail loudly rather than
            // register a malformed parameter.
            return PF_Err_BAD_CALLBACK_PARAM;
        }

        SM_ERR(PF_ADD_PARAM(in_data, -1, &def));
        if (err != PF_Err_NONE) {
            break;
        }
    }

    return err;
}

static PF_Err
ParamsSetup(
    PF_InData   *in_data,
    PF_OutData  *out_data,
    PF_ParamDef *params[],
    PF_LayerDef *output)
{
    if (!in_data || !out_data) return PF_Err_BAD_CALLBACK_PARAM;
    PF_Err err = PF_Err_NONE;

    // Custom StateMotion parameters are registered after the SDK-mandated input
    // layer (index 0). Runtime order is local; persistent identity is the disk
    // ID + native type + match name.
    SM_ERR(registerStateMotionParameters(in_data));

    out_data->num_params = STATEMOTION_NUM_PARAMS +
        static_cast<A_short>(sizeof(statemotion::contract::kBindings) /
                             sizeof(statemotion::contract::kBindings[0]));

    return err;
}

// Map a permanent disk ID to the runtime parameter index used in params[].
// Runtime index = SDK input layer (0) + 1 + binding array position.
static int
smParamIndex(int diskId)
{
    const auto &b = statemotion::contract::kBindings;
    const int n = static_cast<int>(sizeof(b) / sizeof(b[0]));
    for (int i = 0; i < n; ++i) {
        if (b[i].diskId == diskId) return STATEMOTION_INPUT + 1 + i;
    }
    return -1;
}


// Every frame uses independently queried input and output layouts.
static void smWorldToPixels(const PF_EffectWorld* w,statemotion::world::WorldLayout layout,
                            std::vector<statemotion::Pixel>& pixels){
    statemotion::world::worldToPixels(w->data,w->width,w->height,w->rowbytes,layout,pixels);
}
static void smPixelsToWorld(const std::vector<statemotion::Pixel>& pixels,PF_EffectWorld* w,
                            statemotion::world::WorldLayout layout){
    statemotion::world::pixelsToWorld(pixels,w->data,w->width,w->height,w->rowbytes,layout);
}

static PF_Err
Render(
    PF_InData   *in_data,
    PF_OutData  *out_data,
    PF_ParamDef *params[],
    PF_LayerDef *output)
{
    PF_Err err = PF_Err_NONE;
    const unsigned diagnosticFrame=statemotion::hostdiag::beginFrame();
    const auto finish=[&](PF_Err result){
        statemotion::hostdiag::status(diagnosticFrame,"render-result",result);return result;
    };

    if (!in_data || !out_data || !output || !params || !params[STATEMOTION_INPUT]) return finish(PF_Err_BAD_CALLBACK_PARAM);
    // The SDK supplies the registered parameter array for Render; validate
    // every expected definition pointer before reading native union fields.
    for (size_t i = 0; i < sizeof(statemotion::contract::kBindings) / sizeof(statemotion::contract::kBindings[0]); ++i)
        if (!params[STATEMOTION_INPUT + 1 + i]) return finish(PF_Err_BAD_CALLBACK_PARAM);
    PF_EffectWorld *src = &params[STATEMOTION_INPUT]->u.ld;
    PF_EffectWorld *dst = output;
    const auto srcFormat=statemotion::hostformat::query(in_data,src);
    const auto dstFormat=statemotion::hostformat::query(in_data,dst);
    statemotion::hostdiag::line(diagnosticFrame,"input",srcFormat.label,srcFormat.queried,srcFormat.supported,src->width,src->height,src->rowbytes,src->world_flags);
    statemotion::hostdiag::line(diagnosticFrame,"output",dstFormat.label,dstFormat.queried,dstFormat.supported,dst->width,dst->height,dst->rowbytes,dst->world_flags);
    if(!srcFormat.supported||!dstFormat.supported||dstFormat.layout.alpha==statemotion::world::AlphaEncoding::Opaque)
        return finish(PF_Err_BAD_CALLBACK_PARAM);
    if (!statemotion::world::validWorldLayout(src->data, src->width, src->height, src->rowbytes, srcFormat.layout) ||
        !statemotion::world::validWorldLayout(dst->data, dst->width, dst->height, dst->rowbytes, dstFormat.layout))
        return finish(PF_Err_BAD_CALLBACK_PARAM);

    const int W = output->width;
    const int H = output->height;
    const int SW = src->width;
    const int SH = src->height;

    // 1. Read registered params by disk ID (runtime index resolved via smParamIndex).
    #define SM_RD(did) params[smParamIndex(statemotion::ids::did)]
    const int bindingRevision = statemotion::raster::boundedSliderInt(SM_RD(kContractBindingRevision)->u.fs_d.value, 1, 9999, 1);
    const int modeIdx = static_cast<int>(SM_RD(kTransitionMode)->u.pd.value);
    const int alignIdx = static_cast<int>(SM_RD(kTransitionAlignment)->u.pd.value);
    const double dur = SM_RD(kTransitionDurationSeconds)->u.fs_d.value;
    const double delay = SM_RD(kTransitionDelaySeconds)->u.fs_d.value;
    const double manual = SM_RD(kTransitionManualProgress)->u.fs_d.value;
    const int easingIdx = static_cast<int>(SM_RD(kTransitionEasing)->u.pd.value);
    const double cx1 = SM_RD(kTransitionCurveX1)->u.fs_d.value;
    const double cy1 = SM_RD(kTransitionCurveY1)->u.fs_d.value;
    const double cx2 = SM_RD(kTransitionCurveX2)->u.fs_d.value;
    const double cy2 = SM_RD(kTransitionCurveY2)->u.fs_d.value;
    
    const double springFreq = SM_RD(kTransitionSpringFrequency)->u.fs_d.value;
    const double springDamp = SM_RD(kTransitionSpringDamping)->u.fs_d.value;
    const double springVel = SM_RD(kTransitionSpringInitialVelocity)->u.fs_d.value;
    const double bounceCount = SM_RD(kTransitionBounceCount)->u.fs_d.value;
    const double bounceHDecay = SM_RD(kTransitionBounceHeightDecay)->u.fs_d.value;
    const double bounceTDecay = SM_RD(kTransitionBounceTimeDecay)->u.fs_d.value;
    const double bounceHang = SM_RD(kTransitionBounceHangTime)->u.fs_d.value;

    const PF_PointDef &pa = SM_RD(kTransformPositionA)->u.td;
    const PF_PointDef &pb = SM_RD(kTransformPositionB)->u.td;
    const double sxa = SM_RD(kTransformScaleXA)->u.fs_d.value;
    const double sxb = SM_RD(kTransformScaleXB)->u.fs_d.value;
    const double sya = SM_RD(kTransformScaleYA)->u.fs_d.value;
    const double syb = SM_RD(kTransformScaleYB)->u.fs_d.value;
    const double ra = SM_RD(kTransformRotationA)->u.ad.value / 65536.0;
    const double rb = SM_RD(kTransformRotationB)->u.ad.value / 65536.0;
    const PF_PointDef &aa = SM_RD(kTransformAnchorA)->u.td;
    const PF_PointDef &ab = SM_RD(kTransformAnchorB)->u.td;
    const double oa = SM_RD(kTransformOpacityA)->u.fs_d.value;
    const double ob = SM_RD(kTransformOpacityB)->u.fs_d.value;

    // 1b. Read crop parameters (disk IDs 150-159, percent 0-100).
    const double cropLA = SM_RD(kCropLeftA)->u.fs_d.value;
    const double cropLB = SM_RD(kCropLeftB)->u.fs_d.value;
    const double cropRA = SM_RD(kCropRightA)->u.fs_d.value;
    const double cropRB = SM_RD(kCropRightB)->u.fs_d.value;
    const double cropTA = SM_RD(kCropTopA)->u.fs_d.value;
    const double cropTB = SM_RD(kCropTopB)->u.fs_d.value;
    const double cropBA = SM_RD(kCropBottomA)->u.fs_d.value;
    const double cropBB = SM_RD(kCropBottomB)->u.fs_d.value;
    const double cropCRA = SM_RD(kCropCornerRadiusA)->u.fs_d.value;
    const double cropCRB = SM_RD(kCropCornerRadiusB)->u.fs_d.value;

    // 1c. Read shadow parameters (disk IDs 250-257).
    const double shadOpA = SM_RD(kShadowOpacityA)->u.fs_d.value;
    const double shadOpB = SM_RD(kShadowOpacityB)->u.fs_d.value;
    const double shadAngA = SM_RD(kShadowAngleA)->u.ad.value / 65536.0;
    const double shadAngB = SM_RD(kShadowAngleB)->u.ad.value / 65536.0;
    const double shadDistA = SM_RD(kShadowDistanceA)->u.fs_d.value;
    const double shadDistB = SM_RD(kShadowDistanceB)->u.fs_d.value;
    const double shadSoftA = SM_RD(kShadowSoftnessA)->u.fs_d.value;
    const double shadSoftB = SM_RD(kShadowSoftnessB)->u.fs_d.value;

    // 1d. Read stroke and glow parameters (disk IDs 200-216).
    const bool strokeEnA = SM_RD(kStrokeEnabledA)->u.bd.value;
    const bool strokeEnB = SM_RD(kStrokeEnabledB)->u.bd.value;
    const double strokeWidthA = SM_RD(kStrokeWidthA)->u.fs_d.value;
    const double strokeWidthB = SM_RD(kStrokeWidthB)->u.fs_d.value;
    auto readColor = [](const PF_Pixel& c) { return statemotion::Pixel{c.red/255.0, c.green/255.0, c.blue/255.0, c.alpha/255.0}; };
    const auto strokeC1A = readColor(SM_RD(kStrokeColor1A)->u.cd.value);
    const auto strokeC1B = readColor(SM_RD(kStrokeColor1B)->u.cd.value);
    const auto strokeC2A = readColor(SM_RD(kStrokeColor2A)->u.cd.value);
    const auto strokeC2B = readColor(SM_RD(kStrokeColor2B)->u.cd.value);
    const double strokeAngA = SM_RD(kStrokeGradientAngleA)->u.ad.value / 65536.0;
    const double strokeAngB = SM_RD(kStrokeGradientAngleB)->u.ad.value / 65536.0;
    const double strokeSpeed = SM_RD(kStrokeGradientCycleSpeed)->u.fs_d.value;
    const bool glowEnA = SM_RD(kGlowEnabledA)->u.bd.value;
    const bool glowEnB = SM_RD(kGlowEnabledB)->u.bd.value;
    const double glowAmountA = SM_RD(kGlowAmountA)->u.fs_d.value;
    const double glowAmountB = SM_RD(kGlowAmountB)->u.fs_d.value;
    const double glowRadiusA = SM_RD(kGlowRadiusA)->u.fs_d.value;
    const double glowRadiusB = SM_RD(kGlowRadiusB)->u.fs_d.value;

    // 1e. Read motion blur parameters.
    const bool mblurEnabled = SM_RD(kMotionBlurEnabled)->u.bd.value;
    const double mblurAngle = SM_RD(kMotionBlurShutterAngle)->u.fs_d.value;
    const int mblurSamplesRaw = statemotion::raster::boundedSliderInt(SM_RD(kMotionBlurSamples)->u.fs_d.value, 1, 64, 1);
    // Enforce 2..64 range for samples if enabled
    const int mblurSamples = (mblurEnabled && mblurSamplesRaw >= 2) ? (mblurSamplesRaw < 64 ? mblurSamplesRaw : 64) : 1;

    const double anticipation = SM_RD(kTransitionAnticipation)->u.fs_d.value / 100.0;
    const double overshoot = SM_RD(kTransitionOvershoot)->u.fs_d.value / 100.0;
    #undef SM_RD

    // Premiere exposes runtime POINT values as pixels in fixed 16.16.
    auto fixedToDouble = [](PF_Fixed v) { return static_cast<double>(v) / 65536.0; };
    const auto posA = statemotion::native::pointPixelsToPercent(
        fixedToDouble(pa.x_value), fixedToDouble(pa.y_value), W, H);
    const auto posB = statemotion::native::pointPixelsToPercent(
        fixedToDouble(pb.x_value), fixedToDouble(pb.y_value), W, H);
    const auto anchorA = statemotion::native::pointPixelsToPercent(
        fixedToDouble(aa.x_value), fixedToDouble(aa.y_value), SW, SH);
    const auto anchorB = statemotion::native::pointPixelsToPercent(
        fixedToDouble(ab.x_value), fixedToDouble(ab.y_value), SW, SH);

    // 2. Native -> canonical A/B.
    auto A = statemotion::native::buildCanonicalState(
        posA.x, posA.y, sxa, sya, ra, anchorA.x, anchorA.y, oa);
    auto B = statemotion::native::buildCanonicalState(
        posB.x, posB.y, sxb, syb, rb, anchorB.x, anchorB.y, ob);

    std::vector<statemotion::Pixel> srcPix, dstPix;
    struct Ctx { const std::vector<statemotion::Pixel> *buf; int w; };
    Ctx ctx{&srcPix, SW};
    auto sample = [](void *user, int x, int y) -> statemotion::Pixel {
        const auto *c = static_cast<const Ctx *>(user);
        return (*c->buf)[static_cast<size_t>(y) * c->w + x];
    };


    statemotion::FrameRenderInput frame;
    frame.a=A; frame.b=B;
    frame.dimensions={W,H,SW,SH};
    frame.progress=statemotion::host::buildProgressInput(
        in_data->current_time,in_data->total_time,in_data->time_scale,
        statemotion::native::modeFromPopup(modeIdx,bindingRevision),statemotion::native::alignmentFromPopup(alignIdx,bindingRevision),
        dur,delay,manual,static_cast<statemotion::EasingMode>(statemotion::native::popupValue(easingIdx,7,bindingRevision)),
        {cx1,cy1,cx2,cy2,springFreq,springDamp,springVel,bounceCount,bounceHDecay,bounceTDecay,bounceHang,anticipation,overshoot});
    if (!statemotion::evaluateProgress(frame.progress).ok) {
        smWorldToPixels(src, srcFormat.layout, srcPix);
        statemotion::world::identityPixels(srcPix, SW, SH, dstPix, W, H);
        statemotion::licensing::enforceRenderEntitlement(dstPix, W, H);
        statemotion::hostdiag::pixels(diagnosticFrame,"identity-fallback-output",dstPix);
        smPixelsToWorld(dstPix, dst, dstFormat.layout);
        return finish(err);
    }
    frame.sampleCount=mblurEnabled?mblurSamples:1;
    frame.shutterSeconds=statemotion::host::shutterDurationSeconds(
        mblurEnabled,in_data->time_step,in_data->time_scale,mblurAngle);
    // Manual Progress is the only keyframeable native parameter. Previously
    // every shutter sample reused its current value, so keyframed motion had
    // no shutter blur. Sample just this parameter, never the source footage
    // (legacy layer checkout may omit upstream effects). Balance each
    // successful checkout before any render, allocation or worker dispatch.
    if(frame.progress.mode==statemotion::ids::ProgressMode::Manual && mblurEnabled){
        const int samples=statemotion::frameSampleCount(frame.sampleCount,frame.shutterSeconds);
        const auto times=statemotion::host::buildManualCheckoutTimes(
            in_data->current_time,in_data->total_time,in_data->time_step,
            in_data->time_scale,frame.shutterSeconds,samples);
        if(!statemotion::host::manualCheckoutAvailable(times,
            in_data->inter.checkout_param!=nullptr,in_data->inter.checkin_param!=nullptr))
            return finish(PF_Err_INVALID_CALLBACK);
        for(int i=0;i<times.count;++i){
            double value=manual;
            if(i>0 && times.time[i]==times.time[i-1]){
                frame.manualShutterProgress[i]=frame.manualShutterProgress[i-1];
                continue;
            }
            if(times.time[i]!=times.current){
                PF_ParamDef checked;
                AEFX_CLR_STRUCT(checked);
                err=PF_CHECKOUT_PARAM(in_data,smParamIndex(statemotion::ids::kTransitionManualProgress),
                                      times.time[i],times.step,times.scale,&checked);
                if(err!=PF_Err_NONE)return finish(err);
                const bool correctType=checked.param_type==PF_Param_FLOAT_SLIDER;
                if(correctType)value=checked.u.fs_d.value;
                err=PF_CHECKIN_PARAM(in_data,&checked);
                if(err!=PF_Err_NONE)return finish(err);
                if(!correctType)return finish(PF_Err_BAD_CALLBACK_PARAM);
            }
            if(!std::isfinite(value))return finish(PF_Err_BAD_CALLBACK_PARAM);
            frame.manualShutterProgress[i]=std::clamp(value,0.0,100.0)/100.0;
        }
        frame.manualShutterCount=times.count;
    }
    frame.gradientCycleSpeed=strokeSpeed;
    auto &fxA=frame.effectsA;
    fxA.cropLeft=statemotion::native::percentToFraction(cropLA);
    fxA.cropRight=statemotion::native::percentToFraction(cropRA);
    fxA.cropTop=statemotion::native::percentToFraction(cropTA);
    fxA.cropBottom=statemotion::native::percentToFraction(cropBA);
    fxA.cornerRadius=statemotion::native::percentToFraction(cropCRA);
    fxA.shadowOpacity=(shadOpA/100.0);
    fxA.shadowAngleDeg=shadAngA;
    fxA.shadowDistance=shadDistA;
    fxA.shadowSoftness=shadSoftA;
    fxA.strokeEnabled=strokeEnA;
    fxA.strokeWidth=strokeWidthA;
    fxA.strokeColor1=strokeC1A;
    fxA.strokeColor2=strokeC2A;
    fxA.strokeGradientAngleDeg=strokeAngA;
    fxA.glowEnabled=glowEnA;
    fxA.glowAmount=(glowAmountA/100.0);
    fxA.glowRadius=glowRadiusA;
    auto &fxB=frame.effectsB;
    fxB.cropLeft=statemotion::native::percentToFraction(cropLB);
    fxB.cropRight=statemotion::native::percentToFraction(cropRB);
    fxB.cropTop=statemotion::native::percentToFraction(cropTB);
    fxB.cropBottom=statemotion::native::percentToFraction(cropBB);
    fxB.cornerRadius=statemotion::native::percentToFraction(cropCRB);
    fxB.shadowOpacity=(shadOpB/100.0);
    fxB.shadowAngleDeg=shadAngB;
    fxB.shadowDistance=shadDistB;
    fxB.shadowSoftness=shadSoftB;
    fxB.strokeEnabled=strokeEnB;
    fxB.strokeWidth=strokeWidthB;
    fxB.strokeColor1=strokeC1B;
    fxB.strokeColor2=strokeC2B;
    fxB.strokeGradientAngleDeg=strokeAngB;
    fxB.glowEnabled=glowEnB;
    fxB.glowAmount=(glowAmountB/100.0);
    fxB.glowRadius=glowRadiusB;
    const auto plans=statemotion::framePlans(frame);
    if(diagnosticFrame){
        if(!plans.empty())statemotion::hostdiag::plan(diagnosticFrame,plans.front(),statemotion::evaluateProgress(frame.progress).result.easedProgress);
    }
    bool identityVerified=false;
    // An unlicensed render always proceeds through watermark enforcement.
    if (statemotion::licensing::commercialAllowsCleanPixels() &&
        statemotion::world::copyIdentityWorld(plans,
            src->data,SW,SH,src->rowbytes,srcFormat.layout,
            dst->data,W,H,dst->rowbytes,dstFormat.layout,diagnosticFrame?&identityVerified:nullptr)) {
        if(diagnosticFrame&&!identityVerified)return finish(PF_Err_INTERNAL_STRUCT_DAMAGED);
        statemotion::hostdiag::status(diagnosticFrame,"identity-byte-copy",0);
        return finish(PF_Err_NONE);
    }
    smWorldToPixels(src, srcFormat.layout, srcPix);
    statemotion::hostdiag::pixels(diagnosticFrame,"decoded-input",srcPix);
    dstPix.resize(static_cast<size_t>(W)*H);
    const bool usedCuda=statemotion::cuda::tryRender(frame,srcPix.data(),dstPix.data(),W,H);
    const bool usedOpenCL=!usedCuda&&statemotion::compute::tryRender(frame,srcPix.data(),dstPix.data(),W,H);
    statemotion::hostdiag::status(diagnosticFrame,usedCuda?"backend-cuda":usedOpenCL?"backend-opencl":"backend-cpu",0);
    if (!usedCuda && !usedOpenCL) {
        // Source pixels have been copied into an immutable private vector;
        // workers never use Adobe host callbacks or outlive Render.
        statemotion::renderFrame(frame,sample,&ctx,W,H,dstPix.data(),{true,4,256*1024});
    }

    statemotion::licensing::enforceRenderEntitlement(dstPix, W, H);
    statemotion::hostdiag::pixels(diagnosticFrame,"rendered-output",dstPix);
    smPixelsToWorld(dstPix, dst, dstFormat.layout);
    // In an opt-in diagnostic session check the bytes actually handed to
    // Premiere, including format conversion, alpha quantization and stride.
    // Reuse the output scratch vector to avoid another frame allocation.
    if(diagnosticFrame){
        smWorldToPixels(dst,dstFormat.layout,dstPix);
        statemotion::hostdiag::pixels(diagnosticFrame,"encoded-output",dstPix);
    }

    (void)out_data;

    return finish(err);
}

DllExport PF_Err
EntryPointFunc(
    PF_Cmd       cmd,
    PF_InData    *in_data,
    PF_OutData   *out_data,
    PF_ParamDef  *params[],
    PF_LayerDef  *output,
    void         *extra)
{
    PF_Err err = PF_Err_NONE;

    try {
    switch (cmd) {
    case PF_Cmd_ABOUT:
        err = About(in_data, out_data, params, output);
        break;
    case PF_Cmd_GLOBAL_SETUP:
        err = GlobalSetup(in_data, out_data, params, output);
        break;
    case PF_Cmd_GLOBAL_SETDOWN:
        statemotion::licensing::clearCommercialGate();
        statemotion::cuda::shutdown();
        statemotion::compute::shutdown();
        break;
    case PF_Cmd_PARAMS_SETUP:
        err = ParamsSetup(in_data, out_data, params, output);
        break;
    case PF_Cmd_RENDER:
        err = Render(in_data, out_data, params, output);
        break;
    default:
        // Unknown/unhandled commands return the SDK's normal success result.
        break;
    }

    } catch (const std::bad_alloc &) {
        return PF_Err_OUT_OF_MEMORY;
    } catch (...) {
        // No C++ exception may escape the Adobe C entry point. Do not return
        // success with unrendered pixels, especially during export.
        return PF_Err_INTERNAL_STRUCT_DAMAGED;
    }

    return err;
}
