// Native keyframe workflow; uses documented Premiere 26.3 UXP API types.
// No writes during preview, no existing-key overwrite, no effect removal.
// The release gate still requires an actual Premiere host round trip.
import type {premierepro} from '@adobe/premierepro';
import type {StateMotionPreset} from '../domain/presetSchema.ts';
import {bakeCompatibility,planNativeBake,parseRange,sameBakeValue,MAX_BAKE_KEYS,type BakeRange,type BakeProperty,type BakeValue,type BakeSampling,type BakePropertyPlan,type PlannedKey} from '../domain/nativeBakePlan.ts';
type Runtime=Pick<premierepro,'Project'|'TickTime'|'PointF'|'Keyframe'|'ClipProjectItem'>;
type Project=NonNullable<Awaited<ReturnType<Runtime['Project']['getActiveProject']>>>;
type Sequence=NonNullable<Awaited<ReturnType<Project['getActiveSequence']>>>;
type Selected=Awaited<ReturnType<Awaited<ReturnType<Sequence['getSelection']>>['getTrackItems']>>[number];
type VideoItem=Extract<Selected,{getComponentChain:()=>Promise<any>}>;
type Chain=Awaited<ReturnType<VideoItem['getComponentChain']>>;
type Component=ReturnType<Chain['getComponentAtIndex']>;
type Parameter=ReturnType<Component['getParam']>;
type Keyframe=ReturnType<Parameter['createKeyframe']>;
const NATIVE_MATCH='AE.io.github.anmol2k5.statemotion.effect';
const MAX_CLIPS=12;
export interface NativeBakeRequest {
  preset:StateMotionPreset;
  properties:BakeProperty[];
  sampling:BakeSampling;
}
export interface BakeReview {
  readonly clips:readonly {name:string;properties:readonly BakePropertyPlan[]}[];
  readonly totalKeys:number;
  readonly explanation:string;
}
export interface BakeReceipt {readonly label:string;readonly properties:readonly BakeProperty[];readonly clips:number}
interface Job {param:Parameter;component:Component;index:number;base:BakeValue;plan:BakePropertyPlan;prepared?:Keyframe[];observed?:Map<string,BakeValue>}
interface Clip {item:VideoItem;name:string;range:BakeRange;start:string;end:string;chain:Chain;components:Component[];jobs:Job[]}
interface ReviewRecord {project:Project;sequence:Sequence;request:NativeBakeRequest;clips:Clip[];used:boolean}
function check(condition:unknown,message:string):asserts condition{if(!condition)throw Error(message)}
function guid(x:{guid:unknown}){const s=String(x.guid??'');check(s&&s!=='[object Object]'&&s!=='undefined','Project or sequence identity unavailable');return s}
function clone<T>(value:T):T{return JSON.parse(JSON.stringify(value))}
function isVideo(item:Selected):item is VideoItem{return typeof (item as VideoItem)?.getComponentChain==='function'}
function rawValue(n:unknown,property:BakeProperty):BakeValue{
  if(n&&typeof n==='object'&&'value' in n)n=(n as {value:unknown}).value;
  if(property==='Position'){
    const p=n as {x?:unknown;y?:unknown};
    check(p&&typeof p.x==='number'&&Number.isFinite(p.x)&&typeof p.y==='number'&&Number.isFinite(p.y),'Unexpected Position value');
    return {x:p.x,y:p.y};
  }
  check(typeof n==='number'&&Number.isFinite(n),'Unexpected '+property+' value');
  return n;
}
function freshStatic(p:Parameter){return !p.isTimeVarying()&&p.getKeyframeListAsTickTimes().length===0}
function allowedComponent(match:string,display:string):'Motion'|'Opacity'|null{
  // Fail closed on unknown internal effect names or localized display names
  // until an actual host inspection records supported alternatives.
  if(display==='Motion'&&['AE.ADBE Motion','ADBE Motion','AE.ADBE Premiere Motion'].includes(match))return 'Motion';
  if(display==='Opacity'&&['AE.ADBE Opacity','ADBE Opacity'].includes(match))return 'Opacity';
  return null;
}
export function createNativeBakeAdapter(runtime?:Runtime){
  const host=runtime??(globalThis as {require?:(name:string)=>unknown}).require?.('premierepro') as Runtime|undefined;
  if(!host?.Project?.getActiveProject||!host.TickTime?.createWithTicks||!host.PointF||!host.ClipProjectItem?.cast||!Number.isInteger(host.Keyframe?.INTERPOLATION_MODE_LINEAR))return undefined;
  const reviews=new WeakMap<BakeReview,ReviewRecord>();
  const receipts=new WeakMap<BakeReceipt,ReviewRecord>();let latest:BakeReceipt|undefined;
  let busy=false;
  async function snapshot(request:NativeBakeRequest):Promise<ReviewRecord>{
    const p=await host!.Project.getActiveProject(),seq=await p?.getActiveSequence();
    check(p&&seq&&typeof p.lockedAccess==='function'&&typeof p.executeTransaction==='function','Open a supported Premiere timeline');
    guid(p);guid(seq);
    const items=await (await seq.getSelection()).getTrackItems();
    check(items.length>0&&items.length<=MAX_CLIPS&&items.every(isVideo),'Select 1–'+MAX_CLIPS+' ordinary video clips (no audio-only selections)');
    const frameTicks=await seq.getTimebase(),clips:Clip[]=[];
    for(const item of items as VideoItem[]){
      check(Number(await item.getSpeed())===1&&!Number(await item.isSpeedReversed())&&!await item.isAdjustmentLayer(),'Use forward 100% speed video clips; adjustment and retimed clips are not supported');
      const media=host!.ClipProjectItem.cast(await item.getProjectItem());
      // Nested sequences expose their own time mapping, not supported here.
      check(media&&typeof media.isSequence==='function'&&!await media.isSequence(),'Nested sequences and unidentified media are not supported');
      const range={inTicks:(await item.getInPoint()).ticks,outTicks:(await item.getOutPoint()).ticks,frameTicks};
      const start=(await item.getStartTime()).ticks,end=(await item.getEndTime()).ticks;
      parseRange(range);
      check(BigInt(end)-BigInt(start)===BigInt(range.outTicks)-BigInt(range.inTicks),'Source and sequence clip ranges differ');
      const chain=await item.getComponentChain(),components=Array.from({length:chain.getComponentCount()},(_,i)=>chain.getComponentAtIndex(i));
      const found=new Map<BakeProperty,{param:Parameter;component:Component;index:number}>();
      for(const component of components){
        const match=await component.getMatchName(),display=await component.getDisplayName();
        check(match!==NATIVE_MATCH,'Select fresh clips without StateMotion effects; baking on top would double-apply animation');
        const kind=allowedComponent(match,display);if(!kind)continue;
        for(let j=0;j<component.getParamCount();j++){
          const param=component.getParam(j),name=param.displayName as BakeProperty;
          if(!request.properties.includes(name)||kind==='Motion'&&name==='Opacity'||kind==='Opacity'&&name!=='Opacity')continue;
          check(!found.has(name),'Ambiguous '+name+' effect parameter');
          found.set(name,{param,component,index:j});
        }
      }
      const base:Partial<Record<BakeProperty,BakeValue>>={};
      for(const label of request.properties){
        const data=found.get(label);check(data,'Missing compatible English Premiere '+label+' control');
        check(await data.param.areKeyframesSupported()&&freshStatic(data.param),'Existing '+label+' animation is protected; select an unanimated property');
        base[label]=rawValue(await data.param.getValueAtTime(host!.TickTime.createWithTicks(range.inTicks)),label);
      }
      const plans=planNativeBake(request.preset,range,base,request.properties,request.sampling);
      const jobs=plans.map(plan=>({...found.get(plan.property)!,base:base[plan.property]!,plan}));
      clips.push({item,name:await item.getName(),range,start,end,chain,components,jobs});
    }
    check(clips.reduce((n,c)=>n+c.jobs.reduce((m,j)=>m+j.plan.keys.length,0),0)<=MAX_BAKE_KEYS,'Combined clip keyframe budget exceeded');
    return {project:p,sequence:seq,request,clips,used:false};
  }
  async function confirmFresh(r:ReviewRecord){
    const fresh=await snapshot(r.request);
    check(guid(r.project)===guid(fresh.project)&&guid(r.sequence)===guid(fresh.sequence)&&r.clips.length===fresh.clips.length,'Project or selection changed; review again');
    for(const prior of r.clips){
      const next=fresh.clips.find(c=>c.item===prior.item);
      check(next&&next.start===prior.start&&next.end===prior.end&&JSON.stringify(next.range)===JSON.stringify(prior.range),'Clip selection or timing changed; review again');
      check(prior.components.length===next.components.length&&prior.components.every((c,i)=>c===next.components[i]),'Effect chain changed; review again');
      for(const j of prior.jobs){
        const n=next.jobs.find(x=>x.plan.property===j.plan.property);
        check(n&&n.param===j.param&&n.component===j.component&&n.index===j.index&&sameBakeValue(n.base,j.base)&&JSON.stringify(n.plan)===JSON.stringify(j.plan),'A source value or parameter changed; review again');
      }
    }
    return fresh;
  }
  function fence(r:ReviewRecord){
    for(const c of r.clips){
      check(c.chain.getComponentCount()===c.components.length&&c.components.every((x,i)=>c.chain.getComponentAtIndex(i)===x),'Effect chain changed inside lock');
      for(const j of c.jobs)check(j.component.getParam(j.index)===j.param&&freshStatic(j.param),'Animation changed inside lock');
    }
  }
  async function makeKeys(r:ReviewRecord){
    for(const c of r.clips)for(const j of c.jobs){
      j.prepared=[];
      for(const k of j.plan.keys){
        const v=typeof k.value==='number'?k.value:new host!.PointF(k.value.x,k.value.y);
        const key=j.param.createKeyframe(v);key.position=host!.TickTime.createWithTicks(k.timeTicks);
        check(key.position.ticks===k.timeTicks,'Keyframe time conversion failed');
        check(await key.setTemporalInterpolationMode(host!.Keyframe.INTERPOLATION_MODE_LINEAR),'Premiere refused explicit linear key interpolation');
        j.prepared.push(key);
      }
    }
  }
  async function verify(r:ReviewRecord,recordProof=false){
    for(const c of r.clips)for(const j of c.jobs){
      check(j.param.isTimeVarying(),'Premiere did not enable '+j.plan.property+' keyframes');
      const actual=j.param.getKeyframeListAsTickTimes().map(t=>t.ticks),expected=j.plan.keys.map(k=>k.timeTicks);
      check(actual.length===expected.length&&expected.every(t=>actual.includes(t)),'Written keyframe times were not verified for '+j.plan.property);
      for(const k of j.plan.keys){
        const at=host!.TickTime.createWithTicks(k.timeTicks);
        check(sameBakeValue(rawValue(await j.param.getValueAtTime(at),j.plan.property),k.value),'Written keyframe value was not verified for '+j.plan.property);
        const key=j.param.getKeyframePtr(at);
        const observed=rawValue(key.value,j.plan.property);
        check(sameBakeValue(observed,k.value),'Keyframe payload was not verified');
        if(recordProof){(j.observed??=new Map()).set(k.timeTicks,observed)}
        else if(j.observed)check(JSON.stringify(j.observed.get(k.timeTicks))===JSON.stringify(observed),'Owned keyframe value changed after bake');
        check(await key.getTemporalInterpolationMode()===host!.Keyframe.INTERPOLATION_MODE_LINEAR,'Written interpolation was not verified');
      }
    }
  }
  return {
    latestReceipt:()=>latest,
    async review(request:NativeBakeRequest):Promise<BakeReview>{
      if(busy)throw Error('A native bake is already active');
      const compatible=bakeCompatibility(request.preset);
      check(compatible.ok,compatible.reason??'Preset is not compatible');
      const record=await snapshot(clone(request));
      const clips=record.clips.map(c=>({name:c.name,properties:c.jobs.map(j=>clone(j.plan))}));
      const totalKeys=clips.reduce((n,c)=>n+c.properties.reduce((m,j)=>m+j.keys.length,0),0);
      const review:BakeReview={clips,totalKeys,explanation:'Native Motion/Opacity keyframes on fresh properties only. Existing keyframes and StateMotion effect instances are not overwritten. Verify actual footage and motion path in Premiere.'};
      reviews.set(review,record);return review;
    },
    async commit(review:BakeReview,stillCurrent:()=>boolean=()=>true){
      const record=reviews.get(review);check(record&&!record.used,'Review again before applying');check(!busy,'A native bake is already active');record.used=true;busy=true;
      let transactionAttempted=false;
      try{
        check(stillCurrent(),'Bake canceled');
        // Prepare detached keyframe objects; do not touch clip values yet.
        await confirmFresh(record);await makeKeys(record);
        const fresh=await confirmFresh(record);check(stillCurrent(),'Bake canceled');
        let lockEntered=false,committed=false;
        fresh.project.lockedAccess(()=>{
          check(!lockEntered,'Repeated project lock callback');lockEntered=true;check(stillCurrent(),'Bake canceled');fence(fresh);
          // One compound undo transaction, including time-varying flags.
          transactionAttempted=true;
          committed=fresh.project.executeTransaction(group=>{
            for(const c of record.clips)for(const j of c.jobs){
              check(group.addAction(j.param.createSetTimeVaryingAction(true))!==false,'Cannot enable keyframes');
              for(const key of j.prepared!)check(group.addAction(j.param.createAddKeyframeAction(key))!==false,'Cannot create keyframe');
            }
          },'StateMotion native keyframe bake');
        });
        check(lockEntered&&committed,'Premiere refused bake transaction');
        await verify(record,true);
        const receipt:BakeReceipt={label:record.request.preset.name,properties:[...record.request.properties],clips:record.clips.length};
        receipts.set(receipt,record);if(latest)receipts.delete(latest);latest=receipt;
        return {verified:true as const,count:record.clips.reduce((n,c)=>n+c.jobs.reduce((m,j)=>m+j.plan.keys.length,0),0),receipt};
      }catch(e){
        if(transactionAttempted)throw Error((e instanceof Error?e.message:String(e))+'. Do not retry blindly: inspect Effect Controls and Undo the StateMotion transaction if it was applied.');
        throw e;
      }finally{busy=false}
    },
    // Restore only keys this adapter created and independently verified.
    // Reject if *any* owned property has been manually edited meanwhile.
    // No silent rollback or deletion of unrelated keyframes.
    async restore(receipt:BakeReceipt,properties:BakeProperty[],stillCurrent:()=>boolean=()=>true){
      const record=receipts.get(receipt);
      check(record&&properties.length&&new Set(properties).size===properties.length&&properties.every(p=>record.clips.every(c=>c.jobs.some(j=>j.plan.property===p))),'No matching owned bake to restore');
      check(!busy,'A native bake is already active');busy=true;
      let attempted=false;
      try{
        check(stillCurrent(),'Restore canceled');
        const chosen={...record,clips:record.clips.map(c=>({...c,jobs:c.jobs.filter(j=>properties.includes(j.plan.property))}))};
        const p=await host!.Project.getActiveProject(),seq=await p?.getActiveSequence();
        check(p&&seq&&guid(p)===guid(record.project)&&guid(seq)===guid(record.sequence),'Project or sequence changed');
        const items=await (await seq.getSelection()).getTrackItems();
        check(items.length===chosen.clips.length&&chosen.clips.every(c=>items.includes(c.item)),'Select the original baked clips');
        for(const c of chosen.clips){
          check((await c.item.getInPoint()).ticks===c.range.inTicks&&(await c.item.getOutPoint()).ticks===c.range.outTicks&&(await c.item.getStartTime()).ticks===c.start&&(await c.item.getEndTime()).ticks===c.end,'Clip range changed');
          const chain=await c.item.getComponentChain();
          check(chain.getComponentCount()===c.components.length&&c.components.every((component,i)=>chain.getComponentAtIndex(i)===component),'Effect chain changed');
        }
        await verify(chosen);check(stillCurrent(),'Restore canceled');
        let committed=false,entered=false;
        p.lockedAccess(()=>{
          check(!entered,'Repeated lock callback');entered=true;check(stillCurrent(),'Restore canceled');
          for(const c of chosen.clips)for(const j of c.jobs){
            const expected=j.plan.keys.map(k=>k.timeTicks),actual=j.param.getKeyframeListAsTickTimes().map(k=>k.ticks);
            check(j.component.getParam(j.index)===j.param&&j.param.isTimeVarying()&&actual.length===expected.length&&expected.every(t=>actual.includes(t)),'Owned keys changed inside lock');
            for(const t of expected){
              const key=j.param.getKeyframePtr(host!.TickTime.createWithTicks(t));
              check(JSON.stringify(rawValue(key.value,j.plan.property))===JSON.stringify(j.observed?.get(t)),'Owned keyframe payload changed inside lock');
            }
          }
          attempted=true;
          committed=p.executeTransaction(group=>{
            for(const c of chosen.clips)for(const j of c.jobs){
              for(const key of j.plan.keys)check(group.addAction(j.param.createRemoveKeyframeAction(host!.TickTime.createWithTicks(key.timeTicks)))!==false,'Cannot remove owned keyframe');
              check(group.addAction(j.param.createSetTimeVaryingAction(false))!==false,'Cannot restore static property');
              const value=typeof j.base==='number'?j.base:new host!.PointF(j.base.x,j.base.y);
              check(group.addAction(j.param.createSetValueAction(j.param.createKeyframe(value)))!==false,'Cannot restore original value');
            }
          },'StateMotion restore owned native bake');
        });
        check(entered&&committed,'Premiere refused restore transaction');
        for(const c of chosen.clips)for(const j of c.jobs){
          check(freshStatic(j.param)&&sameBakeValue(rawValue(await j.param.getValueAtTime(host!.TickTime.createWithTicks(c.range.inTicks)),j.plan.property),j.base),'Restored base value was not verified');
        }
        for(const c of record.clips)c.jobs=c.jobs.filter(j=>!properties.includes(j.plan.property));
        const remaining=record.clips[0].jobs.map(j=>j.plan.property);
        receipts.delete(receipt);
        const next:BakeReceipt|undefined=remaining.length?{label:receipt.label,properties:remaining,clips:receipt.clips}:undefined;
        if(next)receipts.set(next,record);if(latest===receipt)latest=next;
        return {verified:true as const,receipt:next,restored:properties.length};
      }catch(e){
        if(attempted){receipts.delete(receipt);if(latest===receipt)latest=undefined;throw Error((e instanceof Error?e.message:String(e))+'. Inspect Effect Controls and Undo the restore transaction if applied.')}
        throw e;
      }finally{busy=false}
    }
  }
}
export type NativeBakeAdapter=NonNullable<ReturnType<typeof createNativeBakeAdapter>>;
