import {canonicalDefault,validateParameterValues} from './parameterValues.ts';
import type {StateMotionPreset,ParameterValues,ParameterValue} from './presetSchema.ts';
import {compileCurve,type CurveDocument} from './advancedCurve.ts';
import {evaluateProgress,computeLinearProgress,type ProgressInput} from '../../../progress/progressEngine.ts';
import {AlignmentMode,ProgressMode} from '../../../../../shared/generated/parameterIds.ts';
import {EasingMode} from '../../../progress/easing.ts';
export const BAKE_PROPERTIES=['Position','Scale','Rotation','Opacity'] as const;
export type BakeProperty=typeof BAKE_PROPERTIES[number];
export type BakeValue=number|{x:number;y:number};
export const MAX_BAKE_FRAMES=12000;
export const MAX_BAKE_KEYS=4000;
export const TICKS_PER_SECOND=254016000000n;
export interface BakeRange { inTicks:string;outTicks:string;frameTicks:string }
export interface PropertyTiming { durationSeconds?:number; delaySeconds?:number; alignment?:AlignmentMode }
export interface BakeSampling { propertyTiming?:Partial<Record<BakeProperty,PropertyTiming>>; density:'every-frame'|'adaptive'; maxInterval?:number; tolerance?:number;curve?:CurveDocument;durationSeconds?:number }
export interface PlannedKey {timeTicks:string;value:BakeValue;frame:number}
export interface BakePropertyPlan {property:BakeProperty;keys:PlannedKey[]}
const finite=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
const clamp=(x:number,a:number,b:number)=>Math.min(b,Math.max(a,x));
function number(p:ParameterValues,id:string){const v=p[id]??canonicalDefault(id);if(!finite(v))throw Error('Invalid preset parameter '+id);return v}
function point(v:ParameterValue|undefined){if(v===undefined||v==='frameCenter')return {x:.5,y:.5};if(v&&typeof v==='object'&&finite(v.x)&&finite(v.y))return v;throw Error('Unsupported position reference')}
function equal(a:BakeValue,b:BakeValue){return typeof a==='number'&&typeof b==='number'?a===b:typeof a==='object'&&typeof b==='object'&&a.x===b.x&&a.y===b.y}
const safeIds=new Set(['position','scaleX','scaleY','rotation','opacity'].flatMap(k=>['a','b'].map(s=>'transform.'+k+'.'+s)));
export function bakeCompatibility(p:Pick<StateMotionPreset,'parameters'>):{ok:boolean;properties:BakeProperty[];reason?:string}{
  const valid=validateParameterValues(p.parameters);if(!valid.ok)return {ok:false,properties:[],reason:'Invalid preset contract'};
  const q=p.parameters;
  if(Object.keys(q).some(id=>!id.startsWith('transition.')&&!safeIds.has(id)))return {ok:false,properties:[],reason:'Native keyframes do not reproduce crop, masks, anchor, stroke or other render-only effects.'};
  try {
    if(['a','b'].some(s=>number(q,'transform.scaleX.'+s)!==number(q,'transform.scaleY.'+s)))return {ok:false,properties:[],reason:'Independent scale is not supported'};
    const properties: BakeProperty[]=[];
    for(const label of BAKE_PROPERTIES){
      if(label==='Position'){const a=point(q['transform.position.a']),b=point(q['transform.position.b']);if(a.x!==.5||a.y!==.5||b.x!==.5||b.y!==.5)properties.push(label);continue}
      const key=label==='Scale'?'scaleX':label.toLowerCase(),id='transform.'+key;
      const a=number(q,id+'.a'),b=number(q,id+'.b'),d=label==='Rotation'?0:1;
      if(a!==d||b!==d)properties.push(label);
    }
    return properties.length?{ok:true,properties}:{ok:false,properties,reason:'No supported transform changes'};
  }catch(e){return {ok:false,properties:[],reason:String(e)}}
}
function ticks(input:string){if(typeof input!=='string'||!/^\d{1,22}$/.test(input))throw Error('Invalid clip timing');return BigInt(input)}
export function parseRange(r:BakeRange){
  const start=ticks(r.inTicks),end=ticks(r.outTicks),step=ticks(r.frameTicks);
  if(step<=0n||step>TICKS_PER_SECOND||end<=start||(end-start)%step!==0n)throw Error('Clip is not aligned to the sequence frame interval');
  const frames=(end-start)/step;
  if(frames<2n||frames>BigInt(MAX_BAKE_FRAMES))throw Error('Use a clip between 2 and '+MAX_BAKE_FRAMES+' visible frames');
  return {start,end,step,count:Number(frames),duration:Number(end-start)/Number(TICKS_PER_SECOND),frameSeconds:Number(step)/Number(TICKS_PER_SECOND)};
}
function canonicalProgress(p:ParameterValues,range:ReturnType<typeof parseRange>,sampling:BakeSampling,property:BakeProperty){
  const override=sampling.propertyTiming?.[property];
  const read=(id:string)=>number(p,'transition.'+id);
  const input:Omit<ProgressInput,'visibleElapsedSeconds'>={
    visibleDurationSeconds:range.duration,transitionDurationSeconds:override?.durationSeconds??sampling.durationSeconds??read('durationSeconds'),delaySeconds:override?.delaySeconds??read('delaySeconds'),
    alignment:override?.alignment??read('alignment') as AlignmentMode,mode:read('mode') as ProgressMode,manualProgress:read('manualProgress'),
    easing:read('easing') as EasingMode,curve:{x1:read('curveX1'),y1:read('curveY1'),x2:read('curveX2'),y2:read('curveY2'),
      springFrequency:read('spring.frequency'),springDamping:read('spring.damping'),springInitialVelocity:read('spring.initialVelocity'),
      bounceCount:read('bounce.count'),bounceHeightDecay:read('bounce.heightDecay'),bounceTimeDecay:read('bounce.timeDecay'),bounceHangTime:read('bounce.hangTime'),
      anticipation:read('anticipation'),overshoot:read('overshoot')}
  };
  if(!finite(input.transitionDurationSeconds)||input.transitionDurationSeconds<0||input.transitionDurationSeconds>3600||!finite(input.delaySeconds)||input.delaySeconds<0||input.delaySeconds>3600||![0,1,2].includes(input.alignment))throw Error('Invalid property timing');
  const custom=sampling.curve?compileCurve(sampling.curve):null;
  return (frame:number)=>{
    const elapsed=frame*range.frameSeconds;
    let t:number;
    if(!custom){const out=evaluateProgress({...input,visibleElapsedSeconds:elapsed});if(!out.ok)throw Error('Invalid preset timing');t=out.result.easedProgress;}
    else {
      const l=computeLinearProgress(input.alignment,elapsed,input.visibleDurationSeconds,input.transitionDurationSeconds,input.delaySeconds),f=custom.progress;
      switch(input.mode){
        case ProgressMode.AToB:t=f(l);break;
        case ProgressMode.BToA:t=1-f(l);break;
        case ProgressMode.AToBToA:t=l<=.5?f(2*l):1-f(2*l-1);break;
        case ProgressMode.BToAToB:t=l<=.5?1-f(2*l):f(2*l-1);break;
        case ProgressMode.HoldA:t=0;break;
        case ProgressMode.HoldB:t=1;break;
        case ProgressMode.Manual:t=clamp(input.manualProgress,0,1);break;
      }
    }
    if(!finite(t))throw Error('Invalid progress result');return t;
  }
}
function computeValue(q:ParameterValues,label:BakeProperty,base:BakeValue,t:number):BakeValue{
  if(label==='Position'){
    if(typeof base!=='object'||!finite(base.x)||!finite(base.y)||Math.abs(base.x)>=5||Math.abs(base.y)>=5)throw Error('Unsupported position units; normalized coordinates required');
    const a=point(q['transform.position.a']),b=point(q['transform.position.b']),x=base.x+mix(a.x,b.x,t)-.5,y=base.y+mix(a.y,b.y,t)-.5;
    if(!finite(x)||!finite(y)||Math.abs(x)>=5||Math.abs(y)>=5)throw Error('Position outside verified normalized range');
    return {x,y};
  }
  if(!finite(base))throw Error('Unsupported '+label+' scalar');
  const id='transform.'+(label==='Scale'?'scaleX':label.toLowerCase());
  const value=mix(number(q,id+'.a'),number(q,id+'.b'),t);
  const result=label==='Rotation'?base+value*180/Math.PI:base*value;
  if(!finite(result)||Math.abs(result)>100000)throw Error('Out-of-range '+label);
  if(label==='Scale'){if(result<0||result>10000)throw Error('Signed or extreme scale is unsupported');return result}
  if(label==='Opacity')return clamp(result,0,100);
  return result;
}
function difference(a:BakeValue,b:BakeValue,label:BakeProperty){
  if(typeof a==='number'&&typeof b==='number')return Math.abs(a-b)/(label==='Scale'||label==='Opacity'?100:360);
  if(typeof a==='object'&&typeof b==='object')return Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y));
  throw Error('Mismatched bake value types');
}
function interpolate(a:BakeValue,b:BakeValue,t:number):BakeValue{
  if(typeof a==='number'&&typeof b==='number')return mix(a,b,t);
  if(typeof a==='object'&&typeof b==='object')return {x:mix(a.x,b.x,t),y:mix(a.y,b.y,t)};
  throw Error('Mismatched bake value types');
}
// Adaptive compression checks error at EVERY discarded frame, rather than
// assuming that midpoint error bounds a spring, bounce or overshoot.
function compress(keys:PlannedKey[],label:BakeProperty,sampling:BakeSampling):PlannedKey[]{
  if(sampling.density==='every-frame')return keys;
  const tol=sampling.tolerance??.001,maxSpan=sampling.maxInterval??12;
  if(!finite(tol)||tol<0||tol>.02||!Number.isInteger(maxSpan)||maxSpan<1||maxSpan>120)throw Error('Invalid adaptive density');
  let i=0;const out=[keys[0]];
  while(i<keys.length-1){
    let chosen=i+1;
    for(let j=i+2;j<=Math.min(keys.length-1,i+maxSpan);j++){
      let pass=true;for(let h=i+1;h<j;h++)if(difference(keys[h].value,interpolate(keys[i].value,keys[j].value,(h-i)/(j-i)),label)>tol){pass=false;break}
      if(pass)chosen=j;
    }
    out.push(keys[chosen]);i=chosen;
  }
  return out;
}
export function planNativeBake(preset:Pick<StateMotionPreset,'parameters'>,range:BakeRange,bases:Partial<Record<BakeProperty,BakeValue>>,selected:BakeProperty[],sampling:BakeSampling):BakePropertyPlan[]{
  const compatibility=bakeCompatibility(preset);if(!compatibility.ok)throw Error(compatibility.reason);
  if(!selected.length||new Set(selected).size!==selected.length||selected.some(p=>!compatibility.properties.includes(p)))throw Error('Select only supported preset properties');
  const r=parseRange(range);
  const plans=selected.map(property=>{
    const progress=canonicalProgress(preset.parameters,r,sampling,property),ts=Array.from({length:r.count},(_,i)=>progress(i));
    const base=bases[property];if(base===undefined)throw Error('Missing base '+property);
    const keys=ts.map((t,frame)=>({timeTicks:String(r.start+BigInt(frame)*r.step),value:computeValue(preset.parameters,property,base,t),frame}));
    return {property,keys:compress(keys,property,sampling)};
  });
  if(plans.reduce((n,p)=>n+p.keys.length,0)>MAX_BAKE_KEYS)throw Error('Keyframe budget exceeded; shorten the clip or select adaptive sampling');
  return plans;
}
export function sameBakeValue(a:BakeValue,b:BakeValue){return equal(a,b)||difference(a,b,'Scale')<=1e-7}
