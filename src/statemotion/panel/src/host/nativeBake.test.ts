import assert from 'node:assert/strict';
import {createNativeBakeAdapter} from './nativeBake.ts';
import {curveFromSamples} from '../domain/advancedCurve.ts';
import {TICKS_PER_SECOND} from '../domain/nativeBakePlan.ts';
const frame=String(TICKS_PER_SECOND/30n),start=String(TICKS_PER_SECOND),end=String(TICKS_PER_SECOND*2n);
const time=(ticks:string)=>({ticks,seconds:Number(ticks)/Number(TICKS_PER_SECOND)});
type Action=()=>void;
function fixture(){
  const p:any={displayName:'Scale',varying:false,base:100,keys:new Map<string,any>(),wrongValue:false};
  const makeKey=(val:number)=>({position:time('0'),value:{value:val},mode:0,
    async setTemporalInterpolationMode(m:number){this.mode=m;return true},
    async getTemporalInterpolationMode(){return this.mode}});
  Object.assign(p,{areKeyframesSupported:async()=>true,isTimeVarying:()=>p.varying,
    getKeyframeListAsTickTimes:()=>Array.from(p.keys.keys(),time),
    getKeyframePtr:(t:any)=>p.keys.get(t.ticks),
    getValueAtTime:async(t:any)=>p.keys.has(t.ticks)?p.keys.get(t.ticks).value.value+(p.wrongValue?1:0):p.base,
    createKeyframe:makeKey,createSetTimeVaryingAction:(v:boolean)=>()=>{p.varying=v},
    createAddKeyframeAction:(k:any)=>()=>{p.keys.set(k.position.ticks,k)},
    createRemoveKeyframeAction:(t:any)=>()=>{p.keys.delete(t.ticks)},createSetValueAction:(k:any)=>()=>{p.base=k.value.value}});
  const component:any={getMatchName:async()=> 'AE.ADBE Motion',getDisplayName:async()=> 'Motion',getParamCount:()=>1,getParam:()=>p};
  const components=[component],chain={getComponentCount:()=>components.length,getComponentAtIndex:(i:number)=>components[i]};
  const item:any={getSpeed:async()=>1,isSpeedReversed:async()=>0,isAdjustmentLayer:async()=>false,getProjectItem:async()=>({isSequence:async()=>false}),
    getInPoint:async()=>time(start),getOutPoint:async()=>time(end),getStartTime:async()=>time('0'),getEndTime:async()=>time(start),
    createAddVideoTransitionAction(){throw Error('Not used')},createRemoveVideoTransitionAction(){throw Error('Not used')},getComponentChain:async()=>chain,getName:async()=> 'Fixture'};
  let selected=[item],transactions=0,lock=false,playhead='0',afterCommit=()=>{};
  const seq={guid:'seq',getTimebase:async()=>frame,getPlayerPosition:async()=>time(playhead),getSelection:async()=>({getTrackItems:async()=>selected})};
  const project={guid:'project',getActiveSequence:async()=>seq,lockedAccess:(callback:()=>void)=>{lock=true;try{callback()}finally{lock=false}},
    executeTransaction:(callback:(group:any)=>void)=>{assert.equal(lock,true);const actions:Action[]=[];callback({addAction:(a:Action)=>{actions.push(a);return true}});transactions++;actions.forEach(a=>a());afterCommit();return true}};
  const runtime:any={Project:{getActiveProject:async()=>project},TickTime:{createWithTicks:time},PointF:class{constructor(public x:number,public y:number){}},Keyframe:{INTERPOLATION_MODE_LINEAR:0},ClipProjectItem:{cast:(x:any)=>x}};
  return {p,item,component,components,chain,adapter:createNativeBakeAdapter(runtime)!,setSelected:(v:any[])=>{selected=v},transactions:()=>transactions,setPlayhead:(t:string)=>{playhead=t},setAfterCommit:(cb:()=>void)=>{afterCommit=cb}};
}
const request:any={preset:{name:'Scale',parameters:{'transform.scaleX.b':1.2,'transform.scaleY.b':1.2}},properties:['Scale'],sampling:{density:'every-frame'}};
{
 const f=fixture(),review=await f.adapter.review(request);assert.equal(review.totalKeys,30);assert.equal(f.transactions(),0);
 const result=await f.adapter.commit(review);assert.equal(result.verified,true);assert.equal(result.count,30);assert.equal(f.transactions(),1);assert.equal(f.p.keys.size,30);
 await assert.rejects(f.adapter.commit(review),/Review again/);
 await assert.rejects(f.adapter.review(request),/Existing Scale/);
 const restored=await f.adapter.restore(result.receipt,['Scale']);assert.equal(restored.verified,true);assert.equal(f.transactions(),2);assert.equal(f.p.keys.size,0);assert.equal(f.p.base,100);assert.equal(f.p.varying,false);
}
{
 const f=fixture(),review=await f.adapter.review(request);f.p.base=95;
 await assert.rejects(f.adapter.commit(review),/changed/);assert.equal(f.transactions(),0);
}
{
 const f=fixture(),review=await f.adapter.review(request);f.setSelected([{...f.item}]);
 await assert.rejects(f.adapter.commit(review),/selection or timing changed/);assert.equal(f.transactions(),0);
}
{
 const f=fixture(),review=await f.adapter.review(request);f.components.push({getMatchName:async()=> 'AE.ADBE unrelated',getDisplayName:async()=> 'Unrelated'});
 await assert.rejects(f.adapter.commit(review),/chain changed/);assert.equal(f.transactions(),0);
}
{
 const f=fixture(),review=await f.adapter.review(request);let checks=0;
 await assert.rejects(f.adapter.commit(review,()=>++checks===1),/canceled/);assert.equal(f.transactions(),0);
}
{
 const f=fixture(),review=await f.adapter.review(request);f.p.wrongValue=true;
 await assert.rejects(f.adapter.commit(review),/not verified.*Undo/);assert.equal(f.transactions(),1);
}
{
 const f=fixture();f.item.getProjectItem=async()=>({isSequence:async()=>true});
 await assert.rejects(f.adapter.review(request),/Nested/);assert.equal(f.transactions(),0);
}
{
 const f=fixture();f.components.push({getMatchName:async()=> 'AE.io.github.anmol2k5.statemotion.effect',getDisplayName:async()=> 'StateMotion'});
 await assert.rejects(f.adapter.review(request),/double-apply/);assert.equal(f.transactions(),0);
}
{
 const f=fixture(),review=await f.adapter.review(request),result=await f.adapter.commit(review);
 const first=[...f.p.keys.values()][0] as any;first.value.value=125;
 await assert.rejects(f.adapter.restore(result.receipt,['Scale']),/not verified/);assert.equal(f.transactions(),1);
}
console.log('PASS native bake host contract fixture: reviewed single locked transaction, verified values/times/interpolation, stale/duplicate/cancel/existing/nested/double-render refusal');

const pairRequest={property:'Scale' as const,curve:curveFromSamples([0,2],'speed')};
const source=(frameIndex:number)=>String(BigInt(start)+BigInt(frame)*BigInt(frameIndex));
const timeline=(frameIndex:number)=>String(BigInt(frame)*BigInt(frameIndex));
function animated(){
  const f=fixture();
  f.p.varying=true;f.setPlayhead(timeline(10));
  for(const [at,value,mode] of [[0,60,2],[5,100,0],[15,200,0],[25,140,1]]){
    const key=f.p.createKeyframe(value);key.position=time(source(at));key.mode=mode;f.p.keys.set(key.position.ticks,key);
  }
  // Any attempt to remove/rewrite endpoints or enable animation is a failure.
  f.p.createRemoveKeyframeAction=()=>{throw Error('Unexpected removal')};
  f.p.createSetTimeVaryingAction=()=>{throw Error('Unexpected time flag rewrite')};
  f.p.createSetValueAction=()=>{throw Error('Unexpected value rewrite')};
  return f;
}
function keyPayload(f:ReturnType<typeof animated>,ticks:string){const k=f.p.keys.get(ticks);return {value:k.value.value,mode:k.mode}}
{
 const f=animated(),original=[...f.p.keys.keys()].map(t=>[t,keyPayload(f,t)] as const);
 const review=await f.adapter.reviewPair(pairRequest);
 assert.equal(review.originalCount,4);assert.equal(review.keys.length,9);assert.equal(review.left.ticks,source(5));assert.equal(review.right.ticks,source(15));assert.equal(f.transactions(),0);
 const result=await f.adapter.commitPair(review);assert.deepEqual(result,{verified:true,count:9,originalCount:4});assert.equal(f.transactions(),1);
 assert.equal(f.p.keys.size,13);
 for(const [ticks,payload] of original)assert.deepEqual(keyPayload(f,ticks),payload);
 assert.ok(Math.abs(f.p.keys.get(source(10)).value.value-125)<1e-7);
 await assert.rejects(f.adapter.commitPair(review),/Review/);
}
{
 const f=animated(),r=await f.adapter.reviewPair(pairRequest);f.p.keys.get(source(5)).value.value=90;
 await assert.rejects(f.adapter.commitPair(r),/changed/);assert.equal(f.transactions(),0);
}
{
 const f=animated(),r=await f.adapter.reviewPair(pairRequest);f.p.keys.get(source(25)).mode=0;
 await assert.rejects(f.adapter.commitPair(r),/changed/);assert.equal(f.transactions(),0);
}
{
 const f=animated(),r=await f.adapter.reviewPair(pairRequest);f.setPlayhead(timeline(2));
 await assert.rejects(f.adapter.commitPair(r),/Linear/);assert.equal(f.transactions(),0);
}
{
 const f=animated(),r=await f.adapter.reviewPair(pairRequest);let check=0;
 await assert.rejects(f.adapter.commitPair(r,()=>++check<4),/canceled/);assert.equal(f.transactions(),0);
}
{
 const f=animated(),r=await f.adapter.reviewPair(pairRequest);f.setSelected([{...f.item}]);
 await assert.rejects(f.adapter.commitPair(r),/selection changed/);assert.equal(f.transactions(),0);
}
{
 const f=animated();f.setAfterCommit(()=>{f.p.keys.get(source(25)).mode=0});
 const r=await f.adapter.reviewPair(pairRequest);
 await assert.rejects(f.adapter.commitPair(r),/original keyframe.*Undo/i);assert.equal(f.transactions(),1);
}
{
 const f=animated();f.setPlayhead(timeline(5));
 await assert.rejects(f.adapter.reviewPair(pairRequest),/strictly between/);assert.equal(f.transactions(),0);
 f.setPlayhead(timeline(10));f.item.getSpeed=async()=>1.5;
 await assert.rejects(f.adapter.reviewPair(pairRequest),/retimed/);assert.equal(f.transactions(),0);
}
console.log('PASS adjacent-pair fixture: one insert-only transaction, unchanged original keys/modes, stale and canceled reviews refused, readback failure requests Undo');

// An audio item exposes getComponentChain too. It must never reach the video jobs.
{
 let touched=0;
 const audio={getComponentChain:async()=>{touched++;throw Error('audio chain accessed')}};
 const f=fixture();
 f.setSelected([audio,f.item]);
 const review=await f.adapter.review(request);
 f.setSelected([f.item,audio]);
 const result=await f.adapter.commit(review);
 assert.equal(result.count,30);
 await f.adapter.restore(result.receipt,['Scale']);
 assert.equal(f.p.keys.size,0);
 f.setSelected([audio]);
 await assert.rejects(f.adapter.review(request),/ordinary video/);
 const pair=animated();
 pair.setSelected([audio,pair.item]);
 const pairReview=await pair.adapter.reviewPair(pairRequest);
 assert.equal((await pair.adapter.commitPair(pairReview)).count,9);
 assert.equal(touched,0);
}
// Audio shares many timeline methods, but has none of the video-only methods.
function linkedAudio(f:ReturnType<typeof fixture>){
 const {createAddVideoTransitionAction:_a,createRemoveVideoTransitionAction:_r,...audio}=f.item;
 return {...audio,getName:async()=> 'Linked audio',getComponentChain:async()=>({getComponentCount:()=>0})};
}
{
 const f=fixture(),audio=linkedAudio(f);f.setSelected([audio,f.item]);
 const r=await f.adapter.review(request);assert.equal(r.totalKeys,30);
 const result=await f.adapter.commit(r);assert.equal(result.verified,true);
 assert.equal(f.transactions(),1);
 assert.equal((await f.adapter.restore(result.receipt,['Scale'])).verified,true);
 assert.equal(f.transactions(),2);
}
{
 const f=fixture();f.setSelected([linkedAudio(f)]);
 await assert.rejects(f.adapter.review(request),/ordinary video clips/);
 assert.equal(f.transactions(),0);
}
{
 const f=animated();f.setSelected([linkedAudio(f),f.item]);
 const r=await f.adapter.reviewPair(pairRequest);assert.equal(r.originalCount,4);
 assert.equal((await f.adapter.commitPair(r)).verified,true);
 assert.equal(f.transactions(),1);
}

console.log('PASS linked video/audio bake, verified restore, pair easing and audio-only refusal; video-only actions');

{
 const f=fixture();
 f.item.isDisabled=async()=>true;
 await assert.rejects(f.adapter.review(request),/Enable this video/);
 f.item.isDisabled=async()=>false;
 let offline=false;
 f.item.getProjectItem=async()=>({isSequence:async()=>false,isOffline:async()=>offline});
 const review=await f.adapter.review(request);
 offline=true;
 await assert.rejects(f.adapter.commit(review),/offline/);
 assert.equal(f.transactions(),0);
 offline=false;
 const {receipt}=await f.adapter.commit(await f.adapter.review(request));
 offline=true;
 await assert.rejects(f.adapter.restore(receipt,['Scale']),/offline/);
 assert.equal(f.transactions(),1);
 assert.equal(f.p.keys.size,30);
}
{
 const f=animated();
 f.item.getProjectItem=async()=>({isSequence:async()=>false,isOffline:async()=>true});
 await assert.rejects(f.adapter.reviewPair(pairRequest),/offline/);
 assert.equal(f.transactions(),0);
}
