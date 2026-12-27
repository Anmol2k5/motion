import {evaluateProgress} from '../src/statemotion/progress/progressEngine.ts';
function check(test,msg){if(!test)throw Error(msg)}
function valueOf(v){return v?.value??v}
export function plan(p,frame,start,end,seconds){
 const k=(key,d)=>p['transition.'+key]??d;
 const last=Math.floor((end-start)/frame+1e-5)-1;
 check(Number.isSafeInteger(last)&&last>=2&&frame>0,'Use a clip with at least three frames.');
 const align=k('alignment',0);
 const delay=align===2?0:Math.round(k('delaySeconds',0)/frame);
 const duration=seconds??(align===2?last*frame:k('durationSeconds',1));
 const n=Math.min(last-delay,Math.max(1,Math.round(duration/frame)));
 check(n>=1,'Clip too short for this preset.');
 const first=align===1?last-delay-n:delay;
 const curve={x1:k('curveX1',1/3),x2:k('curveX2',2/3),y1:k('curveY1',0),y2:k('curveY2',1),
 springFrequency:k('spring.frequency',1),springDamping:k('spring.damping',.5),springInitialVelocity:0,
 bounceCount:k('bounce.count',3),bounceHeightDecay:.5,bounceTimeDecay:.5,bounceHangTime:0};
 const frames=Math.min(180,n),keys=[];
 for(let i=0;i<=frames;i++){
   const f=Math.round(n*i/frames);
   const progress=evaluateProgress({visibleElapsedSeconds:f,visibleDurationSeconds:n,transitionDurationSeconds:n,delaySeconds:0,
     alignment:0,mode:k('mode',0),manualProgress:0,easing:k('easing',3),curve});
   check(progress.ok && Number.isFinite(progress.result.easedProgress),'Invalid timing.');
   keys.push({time:start+(first+f)*frame,t:progress.result.easedProgress});
 }
 return keys;
}
export async function apply(ppro,preset,seconds){
 const project=await ppro.Project.getActiveProject();
 const seq=await project?.getActiveSequence();
 check(seq,'Open a timeline first.');
 const items=await (await seq.getSelection()).getTrackItems();
 const clips=[];
 for(const item of items){
  const chain=await item.getComponentChain(),props=new Map();
  for(let i=0;i<chain.getComponentCount();i++){
   const c=chain.getComponentAtIndex(i),name=await c.getDisplayName();
   if(name!=='Motion'&&name!=='Opacity')continue;
   for(let j=0;j<c.getParamCount();j++){
    const param=c.getParam(j);
    if((name==='Motion'&&['Position','Scale','Rotation'].includes(param.displayName))||
      (name==='Opacity'&&param.displayName==='Opacity'))props.set(param.displayName,param);
   }
  }
  if(props.has('Position')||props.has('Scale'))clips.push({item,props});
 }
 check(clips.length===1,'Select one standard video clip in English Premiere.');
 const {item,props}=clips[0];
 check(Number(await item.getSpeed())===1&&!Number(await item.isSpeedReversed()),'Use 100% forward playback speed.');
 const start=await item.getInPoint(),end=await item.getOutPoint();
 const frame=Number(await seq.getTimebase())/254016000000;
 const p=preset.parameters,keys=plan(p,frame,start.seconds,end.seconds,seconds);
 const jobs=[];
 for(const [label,id,def] of [['Scale','scaleX',1],['Position','position','frameCenter'],['Rotation','rotation',0],['Opacity','opacity',1]]){
  const a=p['transform.'+id+'.a']??def,b=p['transform.'+id+'.b']??def;
  if(a===def&&b===def)continue;
  const param=props.get(label);
  check(param && await param.areKeyframesSupported(),'Cannot animate '+label+'. Check uniform scale and UI language.');
  check(!param.isTimeVarying(),label+' already animated. Choose a fresh clip.');
  const base=valueOf(await param.getValueAtTime(start));
  const lerp=(a,b,t)=>a+(b-a)*t;
  let compute;
  if(label==='Position'){
   const x=base?.x??base?.[0],y=base?.y??base?.[1];
   check([x,y].every(v=>Number.isFinite(v)&&Math.abs(v)<5),'Unsupported position units.');
   compute=t=>new ppro.PointF(x+lerp(a.x??.5,b.x??.5,t)-.5,y+lerp(a.y??.5,b.y??.5,t)-.5);
  }else{
   check(Number.isFinite(base),'Unexpected '+label+' value.');
   compute=t=>label==='Rotation'?base+lerp(a,b,t)*180/Math.PI:
     Math.max(0,Math.min(label==='Scale'?10000:100,base*lerp(a,b,t)));
  }
  jobs.push({param,values:keys.map(k=>({time:ppro.TickTime.createWithSeconds(k.time),value:compute(k.t)}))});
 }
 check(jobs.length,'No compatible controls.');
 let stage=0;
 try{
  project.lockedAccess(()=>{
   check(jobs.every(j=>!j.param.isTimeVarying()),'Animation changed, retry.');
   check(project.executeTransaction(group=>{
    for(const {param} of jobs)check(group.addAction(param.createSetTimeVaryingAction(true))!==false,'Cannot enable keys.');
   },'StateMotion Keys - Enable animation'),'Enable failed.');
   stage=1;
   check(project.executeTransaction(group=>{
    for(const {param,values} of jobs)for(const {time,value} of values){
     const key=param.createKeyframe(value);key.position=time;
     check(group.addAction(param.createAddKeyframeAction(key))!==false,'Cannot add key.');
    }
   },'StateMotion Keys - '+preset.name),'Keyframe write failed.');
   stage=2;
  });
  for(const {param,values} of jobs){
   const times=await param.getKeyframeListAsTickTimes();
   check(values.every(v=>times.some(t=>Math.abs(t.seconds-v.time.seconds)<frame*.1)),'Key times unconfirmed.');
  }
 }catch(e){throw Error(e.message+(stage?' Check Effect Controls and undo '+stage+' step(s) if needed.':''))}
 return jobs.length*keys.length;
}
