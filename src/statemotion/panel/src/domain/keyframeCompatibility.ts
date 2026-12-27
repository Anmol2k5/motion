import type {StateMotionPreset} from './presetSchema.ts';
// A native-keyframe candidate changes only supported intrinsic transform/opacity
// properties; selection, host APIs, timing and existing keys still need review.
// The 57 original Keys presets are a subset of the 105 full-effect presets.
const motionKeys=new Set(['position','scaleX','scaleY','rotation','opacity'].flatMap(key=>['a','b'].map(state=>'transform.'+key+'.'+state)));
const timingKeys=new Set(['durationSeconds','delaySeconds','alignment','mode','manualProgress','easing','curveX1','curveY1','curveX2','curveY2','spring.frequency','spring.damping','spring.initialVelocity','bounce.count','bounce.heightDecay','bounce.timeDecay','bounce.hangTime','anticipation','overshoot'].map(key=>'transition.'+key));
export function supportsKeyframePreset(preset:Pick<StateMotionPreset,'parameters'>):boolean {
 const p=preset.parameters;
 if(!Object.keys(p).every(k=>motionKeys.has(k)||timingKeys.has(k)))return false;
 if(!['a','b'].every(state=>(p['transform.scaleX.'+state]??1)===(p['transform.scaleY.'+state]??1)))return false;
 return Object.keys(p).some(k=>motionKeys.has(k));
}
