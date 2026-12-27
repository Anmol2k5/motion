import assert from 'node:assert/strict';
import {createNativeBakeAdapter} from './nativeBake.ts';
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
    getComponentChain:async()=>chain,getName:async()=> 'Fixture'};
  let selected=[item],transactions=0,lock=false;
  const seq={guid:'seq',getTimebase:async()=>frame,getSelection:async()=>({getTrackItems:async()=>selected})};
  const project={guid:'project',getActiveSequence:async()=>seq,lockedAccess:(callback:()=>void)=>{lock=true;try{callback()}finally{lock=false}},
    executeTransaction:(callback:(group:any)=>void)=>{assert.equal(lock,true);const actions:Action[]=[];callback({addAction:(a:Action)=>{actions.push(a);return true}});transactions++;actions.forEach(a=>a());return true}};
  const runtime:any={Project:{getActiveProject:async()=>project},TickTime:{createWithTicks:time},PointF:class{constructor(public x:number,public y:number){}},Keyframe:{INTERPOLATION_MODE_LINEAR:0},ClipProjectItem:{cast:(x:any)=>x}};
  return {p,item,component,components,chain,adapter:createNativeBakeAdapter(runtime)!,setSelected:(v:any[])=>{selected=v},transactions:()=>transactions};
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
