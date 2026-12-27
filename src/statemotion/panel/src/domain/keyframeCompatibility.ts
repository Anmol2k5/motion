import type {StateMotionPreset} from './presetSchema.ts';
import {bakeCompatibility} from './nativeBakePlan.ts';
// Single source of truth for gallery and review; host selection and native
// capability checks occur only when the user explicitly reviews a bake.
export const supportsKeyframePreset=(preset:Pick<StateMotionPreset,'parameters'>):boolean=>bakeCompatibility(preset).ok;
