// StateMotion - host-time adapter unit tests (pure, SDK-free). See plan Task 4.

#include "statemotion_host_time.hpp"

#include <cmath>
#include <cstdio>
#include <limits>

namespace {
int g_fail = 0;
void check(bool ok, const char* n) {
    std::printf("%s  %s\n", ok ? "PASS" : "FAIL", n);
    if (!ok) ++g_fail;
}
}  // namespace

int main() {
    using namespace statemotion::host;

    // 60000 scale: frame at 30000 of 60000 total => 0.5s elapsed, 1.0s duration.
    auto p = buildProgressInput(30000, 60000, 60000,
        statemotion::ids::ProgressMode::AToB, statemotion::ids::AlignmentMode::EntireClip,
        1.0, 0.0, 0.0);
    check(std::abs(p.visibleElapsedSeconds - 0.5) < 1e-9, "elapsed 30000/60000");
    check(std::abs(p.visibleDurationSeconds - 1.0) < 1e-9, "duration 60000/60000");
    check(std::abs(p.transitionDurationSeconds - 1.0) < 1e-9, "duration passed through");
    check(p.mode == statemotion::ids::ProgressMode::AToB, "mode passed through");
    check(p.alignment == statemotion::ids::AlignmentMode::EntireClip, "alignment passed through");

    // Different scale (30000): 15000/30000 = 0.5s still.
    auto p2 = buildProgressInput(15000, 30000, 30000,
        statemotion::ids::ProgressMode::AToB, statemotion::ids::AlignmentMode::EntireClip,
        1.0, 0.0, 0.0);
    check(std::abs(p2.visibleElapsedSeconds - 0.5) < 1e-9, "elapsed scale-independent");

    // zero scale guard (treated as 1 to avoid divide-by-zero).
    auto z = buildProgressInput(30000, 60000, 0,
        statemotion::ids::ProgressMode::AToB, statemotion::ids::AlignmentMode::EntireClip,
        1.0, 0.0, 0.0);
    check(std::abs(z.visibleElapsedSeconds - 30000.0) < 1e-9, "zero scale guarded (scale=1)");

    // manual 0..100 -> 0..1 (native units).
    auto m = buildProgressInput(0, 100, 100,
        statemotion::ids::ProgressMode::Manual, statemotion::ids::AlignmentMode::ClipStart,
        0.0, 0.0, 50.0);
    check(std::abs(m.manualProgress - 0.5) < 1e-9, "manual 50 -> 0.5");
    auto m2 = buildProgressInput(0, 100, 100,
        statemotion::ids::ProgressMode::Manual, statemotion::ids::AlignmentMode::ClipStart,
        0.0, 0.0, 100.0);
    check(std::abs(m2.manualProgress - 1.0) < 1e-9, "manual 100 -> 1.0");
    auto m3 = buildProgressInput(0, 100, 100,
        statemotion::ids::ProgressMode::Manual, statemotion::ids::AlignmentMode::ClipStart,
        0.0, 0.0, 0.0);
    check(std::abs(m3.manualProgress) < 1e-12, "manual 0 -> 0.0");
    auto mo = buildProgressInput(0, 100, 100,
        statemotion::ids::ProgressMode::Manual, statemotion::ids::AlignmentMode::ClipStart,
        0.0, 0.0, 250.0);
    check(std::abs(mo.manualProgress - 1.0) < 1e-12, "manual >100 clamps to 1");

    check(std::abs(shutterDurationSeconds(true,1001,30000,180)-1001.0/60000.0)<1e-12,"fractional frame shutter duration");
    check(shutterDurationSeconds(true,-1001,30000,180)==shutterDurationSeconds(true,1001,30000,180),"reverse-time shutter samples positive interval");
    check(shutterDurationSeconds(true,0,30000,180)==0,"held frame no shutter interval");
    check(shutterDurationSeconds(true,1,0,180)==0,"invalid time base no shutter interval");
    check(shutterDurationSeconds(false,1001,30000,180)==0,"disabled shutter");
    check(shutterDurationSeconds(true,1001,30000,std::numeric_limits<double>::quiet_NaN())==0,"nonfinite shutter angle");
    check(shutterDurationSeconds(true,1001,30000,720)==2002.0/30000.0,"contract permits 720-degree shutter");
    check(shutterDurationSeconds(true,1001,30000,1440)==2002.0/30000.0,"out-of-range shutter angle clamped");
    const auto fractional=buildManualCheckoutTimes(15,30,1,30,1.0/30.0,5);
    check(fractional.count==5&&fractional.scale>30,"manual shutter refines timebase");
    check(fractional.time[2]==fractional.current&&fractional.time[0]<fractional.current&&fractional.time[4]>fractional.current,"manual shutter centered at current time");
    check(fractional.time[0]<fractional.time[1]&&fractional.time[1]<fractional.time[2]&&fractional.time[2]<fractional.time[3]&&fractional.time[3]<fractional.time[4],"subframe checkout times distinct");
    const auto left=buildManualCheckoutTimes(0,30,1,30,1.0/30.0,5);
    const auto right=buildManualCheckoutTimes(30,30,-1,30,1.0/30.0,5);
    check(left.time[0]==0&&left.time[2]==0,"clip start shutter holds at boundary");
    check(right.time[2]==right.scale&&right.time[4]==right.scale&&right.step<0,"clip end and reverse checkout step");
    const auto maxTime=buildManualCheckoutTimes(2147483600L,2147483647L,-20,2147483647L,.5,64);
    check(maxTime.count==64&&maxTime.scale==2147483647L&&maxTime.time[63]==2147483647L&&maxTime.time[0]>=0,"large SDK timebase cannot overflow");
    check(buildManualCheckoutTimes(0,1,1,0,1,3).count==0,"invalid checkout timebase refused");
    check(buildManualCheckoutTimes(0,1,1,1,1,65).count==0,"over-budget count refused");
    check(manualCheckoutAvailable(fractional,true,true),"off-time samples require available checkout and checkin callbacks");
    check(!manualCheckoutAvailable(fractional,false,true),"missing checkout rejected before borrowing");
    check(!manualCheckoutAvailable(fractional,true,false),"missing checkin rejected before borrowing");
    ManualCheckoutTimes sameTime; sameTime.count=3;sameTime.current=17;sameTime.time={17,17,17};
    check(manualCheckoutAvailable(sameTime,false,false),"same-time samples use existing parameter without callbacks");
    sameTime.count=65;check(!manualCheckoutAvailable(sameTime,true,true),"corrupt count rejected before callback scan");
    const std::int64_t unsignedScale=4294967295LL;
    auto highScale=buildProgressInput(1000000000L,2000000000L,unsignedScale,
        statemotion::ids::ProgressMode::AToB,statemotion::ids::AlignmentMode::EntireClip,1.0,0.0,0.0);
    check(std::abs(highScale.visibleElapsedSeconds-1000000000.0/4294967295.0)<1e-12&&
          std::abs(highScale.visibleDurationSeconds-2000000000.0/4294967295.0)<1e-12,"unsigned SDK scale preserved for clip progress");
    check(std::abs(shutterDurationSeconds(true,1000000000L,unsignedScale,180)-500000000.0/4294967295.0)<1e-12,"unsigned SDK scale preserved for shutter duration");
    auto unsignedTimes=buildManualCheckoutTimes(1000000000L,2000000000L,1000000L,unsignedScale,.1,5);
    check(unsignedTimes.count==5&&unsignedTimes.scale==UINT32_MAX&&unsignedTimes.current==1000000000L&&
          unsignedTimes.time[0]<unsignedTimes.current&&unsignedTimes.time[4]>unsignedTimes.current,"unsigned max SDK scale checkout without wrap");
    check(buildManualCheckoutTimes(1,2,1,4294967296LL,1,3).count==0,"scale beyond unsigned SDK range rejected");
    check(fractional.scale==30*1024&&fractional.step==1024&&fractional.current==15*1024,"ordinary checkout refinement unchanged");
    std::printf("\n%s: %d failures\n", g_fail ? "FAILED" : "ALL PASSED", g_fail);
    return g_fail ? 1 : 0;
}
