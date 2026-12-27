import {compileCurve,validateCurve,type CurveDocument} from './advancedCurve.ts';
import {TICKS_PER_SECOND,type PlannedKey} from './nativeBakePlan.ts';

// The supported native workflow edits only scalar keyframe pairs. Spatial
// Position/Anchor points and non-linear original endpoints are deliberately
// excluded by the host adapter, which does not know spatial tangent metadata.
export type PairProperty='Scale'|'Rotation'|'Opacity';
export interface OriginalPairKey {ticks:string;value:number;interpolation:number}
export const MAX_PAIR_KEYS=1200;
const MAX_ORIGINAL_KEYS=4000;
const toTicks=(s:string)=>{if(typeof s!=='string'||!/^\d{1,22}$/.test(s))throw Error('Invalid keyframe time');return BigInt(s)};
export function selectAdjacentPair(keys:OriginalPairKey[],playheadTicks:string){
  if(keys.length<2||keys.length>MAX_ORIGINAL_KEYS)throw Error('Select an animated property with 2–'+MAX_ORIGINAL_KEYS+' original keys');
  const play=toTicks(playheadTicks);
  const ordered=[...keys].sort((a,b)=>toTicks(a.ticks)<toTicks(b.ticks)?-1:toTicks(a.ticks)>toTicks(b.ticks)?1:0);
  if(ordered.some((k,i)=>!Number.isFinite(k.value)||!Number.isInteger(k.interpolation)||(i>0&&toTicks(k.ticks)===toTicks(ordered[i-1].ticks))))throw Error('Invalid or ambiguous original keyframes');
  if(ordered.some(k=>toTicks(k.ticks)===play))throw Error('Place the playhead strictly between the two keys, not on an existing key');
  const right=ordered.findIndex(k=>toTicks(k.ticks)>play);
  if(right<=0)throw Error('No adjacent pair surrounds the playhead');
  return {left:ordered[right-1],right:ordered[right],ordered};
}
export interface PairPlanInput {
  property:PairProperty;
  curve:CurveDocument;
  original:OriginalPairKey[];
  playheadTicks:string;
  frameTicks:string;
  inTicks:string;
  outTicks:string;
  linearMode:number;
}
export function planAdjacentPair(input:PairPlanInput){
  if(!['Scale','Rotation','Opacity'].includes(input.property))throw Error('Only scalar Scale, Rotation and Opacity keyframes are supported');
  const {left,right,ordered}=selectAdjacentPair(input.original,input.playheadTicks);
  if(left.interpolation!==input.linearMode||right.interpolation!==input.linearMode)throw Error('Both original endpoints must already have Linear temporal interpolation; other interpolation would affect adjacent animation');
  const start=toTicks(left.ticks),end=toTicks(right.ticks),frame=toTicks(input.frameTicks),clipIn=toTicks(input.inTicks),clipOut=toTicks(input.outTicks);
  if(frame<=0n||frame>TICKS_PER_SECOND||clipOut<=clipIn||start<clipIn||end>=clipOut||start>=end||(start-clipIn)%frame!==0n||(end-start)%frame!==0n)throw Error('The selected pair must be on whole source frames inside the visible clip');
  const span=(end-start)/frame;
  if(span<2n||span-1n>BigInt(MAX_PAIR_KEYS)||BigInt(ordered.length)+span-1n>BigInt(MAX_ORIGINAL_KEYS))throw Error('The pair exceeds the interior-frame or combined keyframe budget (minimum one interior frame, maximum '+MAX_PAIR_KEYS+' additions)');
  if(left.value===right.value)throw Error('The adjacent endpoints have equal values');
  const graph=compileCurve(validateCurve(input.curve));
  const keys:PlannedKey[]=[];
  let changes=false;
  for(let i=1;i<Number(span);i++){
    const t=i/Number(span),value=left.value+(right.value-left.value)*graph.progress(t),linear=left.value+(right.value-left.value)*t;
    if(!Number.isFinite(value)||Math.abs(value)>100000||input.property==='Opacity'&&(value<0||value>100)||input.property==='Scale'&&(value<0||value>10000))throw Error('Curve overshoot is outside the supported '+input.property+' range');
    if(Math.abs(value-linear)>1e-6)changes=true;
    keys.push({timeTicks:String(start+BigInt(i)*frame),value,frame:i});
  }
  if(!changes)throw Error('The sampled graph does not change this already-linear keyframe pair');
  return {left,right,original:ordered,keys};
}
