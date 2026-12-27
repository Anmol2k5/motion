// StateMotion - native effect load-proof host-independent checks.
//
// These tests cover only the pure registration constants (match name, display
// name, internal version packing). They do NOT build against the Adobe SDK and
// do NOT mock a host. The real acceptance test is the Premiere host load.
//
// The literals here mirror src/statemotion/adobe/statemotion_effect.h and
// statemotion_effect.r and must stay in agreement with the permanent identity.

#include <cstring>
#include <cstdio>

static int g_failures = 0;

static void check(bool ok, const char *name)
{
    std::printf("%s  %s\n", ok ? "PASS" : "FAIL", name);
    if (!ok) g_failures++;
}

// Mirrors the SDK PF_VERSION packing shape used in GlobalSetup.
static long packVersion(int major, int minor, int bug, int stage, int build)
{
    // Verified against the actual official Windows Effect SDK AE_Effect.h:
    // build 9 bits, stage 2, bugfix 4, subversion 4, low major 3.
    // This mirrors the supported low-major (<8) encoding, not arbitrary
    // future SDK version encodings.
    return ((major & 0x07) << 19) |
           ((minor & 0x0f) << 15) |
           ((bug   & 0x0f) << 11) |
           ((stage & 0x03) << 9) |
           (build & 0x1ff);
}

int main()
{
    // Permanent registration identity.
    static const char kMatchName[] = "AE.io.github.anmol2k5.statemotion.effect";
    static const char kDisplayName[] = "StateMotion";
    static const char kCategory[] = "StateMotion";

    check(std::strcmp(kMatchName, "AE.io.github.anmol2k5.statemotion.effect") == 0,
          "match name is permanent StateMotion identity");
    check(std::strncmp(kMatchName, "AE.io.github.anmol2k5.", 20) == 0,
          "match name uses permanent namespace");
    check(std::strcmp(kDisplayName, "StateMotion") == 0,
          "display name is StateMotion");
    check(std::strcmp(kCategory, "StateMotion") == 0,
          "category is StateMotion");

    // No Adobe endorsement wording in identity strings.
    check(std::strstr(kMatchName, "Adobe") == nullptr,
          "match name does not imply Adobe endorsement");
    check(std::strstr(kDisplayName, "Adobe") == nullptr,
          "display name does not imply Adobe endorsement");

    // Internal development version 0.1.1-dev.
    const long packed = packVersion(0, 1, 1, 0, 0);
    check(packed == 34816, "version 0.1.1 DEVELOPMENT packs to 0x8800");
    check(((packed >> 19) & 0x07) == 0, "packed major == 0");
    check(((packed >> 15) & 0x0f) == 1, "packed minor == 1");
    check(((packed >> 11) & 0x0f) == 1, "packed patch == 1");

    std::printf("\n%s: %d failures\n",
                g_failures ? "FAILED" : "ALL PASSED", g_failures);
    return g_failures ? 1 : 0;
}
