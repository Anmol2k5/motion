const byId = id => document.getElementById(id);
const curves = {
  push: t => 1 + .15*t*t*(3-2*t),
  pull: t => 1 + .15*(1-t*t*(3-2*t)),
  pop: t => 1 + 2.7*(t-1)**3 + 1.7*(t-1)**2,
  pulse: t => 1 + .12*Math.sin(Math.PI*t)**2,
  fade: t => t*t*(3-2*t),
  out: t => 1-t*t*(3-2*t)
};
function check(ok, msg) { if (!ok) throw Error(msg); }
async function target(sequence, opacity) {
  const clips = [];
  for (const item of await (await sequence.getSelection()).getTrackItems()) {
    const chain = await item.getComponentChain();
    let motion, alpha;
    for (let i=0; i<chain.getComponentCount(); i++) {
      const component = chain.getComponentAtIndex(i);
      const name = await component.getDisplayName();
      if (name === 'Motion') motion = component;
      if (name === 'Opacity') alpha = component;
    }
    if (motion) clips.push({item, component:opacity ? alpha : motion});
  }
  check(clips.length === 1, 'Select one video clip in an English Premiere timeline.');
  const {item,component} = clips[0];
  check(component,'Opacity unavailable.');
  for (let i=0;i<component.getParamCount();i++) {
    const param = component.getParam(i);
    if (param.displayName === (opacity ? 'Opacity' : 'Scale')) return {item,param};
  }
  throw Error('Property unavailable. Use a standard video clip with uniform scale.');
}
async function apply(ppro, kind, seconds) {
  const project = await ppro.Project.getActiveProject();
  const seq = project && await project.getActiveSequence();
  check(seq,'Open a project and timeline first.');
  const {item,param} = await target(seq,kind==='fade'||kind==='out');
  check(Number(await item.getSpeed()) === 1 && !Number(await item.isSpeedReversed()), 'Use a forward clip at 100% speed.');
  check(await param.areKeyframesSupported(),'Keyframes unavailable.');
  check(!param.isTimeVarying(),'Property already animated. Undo or try another clip.');
  const raw = await param.getValueAtTime(await item.getInPoint());
  const base = typeof raw === "number" ? raw : raw?.value;
  check(typeof base==='number' && Number.isFinite(base) && base>0,'Set a positive starting value.');
  const start = (await item.getInPoint()).seconds;
  const end = (await item.getOutPoint()).seconds;
  const frame = Number(await seq.getTimebase()) / 254016000000;
  check(Number.isFinite(frame) && frame>0 && Number.isFinite(end-start),'Invalid sequence timing.');
  const last = Math.floor((end-start)/frame+1e-5)-1;
  const count = Math.min(last,Math.round(seconds/frame));
  check(count>=2 && count<=500,'Unsupported clip length or frame rate.');
  const offset = kind==='out' ? last-count : 0;
  const keys=[];
  for (let i=0;i<=count;i++) {
    const value = base*Math.max(0,curves[kind](i/count));
    keys.push({value,time:ppro.TickTime.createWithSeconds(start+(offset+i)*frame)});
  }
  let ok=false;
  project.lockedAccess(()=>{
    check(!param.isTimeVarying(),'Animation changed. Select the clip again.');
    const enabled=project.executeTransaction(group=>{
      check(group.addAction(param.createSetTimeVaryingAction(true))!==false,'Cannot enable keyframes.');
    },'StateMotion Lite · Enable animation');
    check(enabled && param.isTimeVarying(),'Could not enable animation. Check Effect Controls.');
    ok=project.executeTransaction(group=>{
      for(const {time,value} of keys){
        const key=param.createKeyframe(value);
        key.position=time;
        check(group.addAction(param.createAddKeyframeAction(key))!==false,'Cannot add keyframe.');
      }
    },'StateMotion Lite · '+kind);
  });
  check(ok,'Premiere declined the edit. Check Effect Controls.');
  const times=await param.getKeyframeListAsTickTimes();
  check(keys.every(k=>times.some(t=>Math.abs(t.seconds-k.time.seconds)<frame*.1)),
    'Could not verify all keys. Check Effect Controls and undo if needed.');
  return keys.length;
}
let duration=1, busy=false;
const durations={short:.5,medium:1,long:2};
for(const id of Object.keys(durations)) byId(id).addEventListener('click',()=>{
  duration=durations[id];
  for(const name of Object.keys(durations)) byId(name).className=name===id?'on':'';
});
for(const kind of Object.keys(curves)) byId(kind).addEventListener('click',async()=>{
  if(busy)return;
  busy=true;
  try{
    byId('status').textContent='Checking selection…';
    const count=await apply(require('premierepro'),kind,duration);
    byId('status').textContent=count+' keys verified. Play the '+(kind==='out'?'end':'start')+' of the clip.';
  }catch(error){byId('status').textContent=error.message || String(error);}
  finally{busy=false;}
});
