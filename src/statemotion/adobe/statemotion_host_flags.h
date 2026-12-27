#ifndef STATEMOTION_HOST_FLAGS_H
#define STATEMOTION_HOST_FLAGS_H
// Shared literal for Adobe resource compiler and SDK compilation.
// PF_OutFlag_NON_PARAM_VARY (bit 2) | PF_OutFlag_WIDE_TIME_INPUT (bit 1),
// checked against the installed SDK
// by static_assert in GlobalSetup. No color-depth capability is declared.
#define STATEMOTION_GLOBAL_OUTFLAGS 0x00000006
#endif
