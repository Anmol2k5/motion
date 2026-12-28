import {el,clear,svgFromString} from './components.ts';
import type {PairProperty} from '../domain/adjacentPair.ts';
import type {CurveDocument} from '../domain/advancedCurve.ts';
import type {StateMotionPreset} from '../domain/presetSchema.ts';
import {bakeCompatibility,type BakeProperty,type BakeValue,type PropertyTiming} from '../domain/nativeBakePlan.ts';
import {createNativeBakeAdapter,type NativeBakeAdapter,type BakeReview,type BakeReceipt,type PairBakeReview} from '../host/nativeBake.ts';
export interface NativeBakeOptions {
  getCurve?:()=>CurveDocument;
  getPreset?:()=>StateMotionPreset|undefined;
  adapter?:NativeBakeAdapter|null;
}
function format(v:BakeValue):string{return typeof v==='number'?String(Number(v.toFixed(4))):`(${Number(v.x.toFixed(4))}, ${Number(v.y.toFixed(4))})`}
export function mountNativeBakePanel(container:HTMLElement,options:NativeBakeOptions={}){
  let adapter:NativeBakeAdapter|undefined;
  try{adapter=options.adapter===null?undefined:options.adapter??createNativeBakeAdapter()}catch{/* browser and unsupported host */}
  const root=el('section',{class:'sm-native-bake','aria-label':'Native Premiere keyframe workflow'});
  const help=el('p',{class:'sm-small',text:'Apply a compatible preset as editable Premiere Motion/Opacity keys on fresh clips. Select ordinary video clips at 100% forward speed. Existing keyframes and native StateMotion effects are protected.'});
  const source=el('h3'),props=el('div',{class:'sm-actionbar'}),sampling=el('select',{class:'sm-input','aria-label':'Frame sampling'});
  sampling.append(el('option',{value:'adaptive',text:'Adaptive (bounded frame error)'}),el('option',{value:'every-frame',text:'Every visible frame'}));sampling.value='adaptive';
  const override=el('input',{type:'checkbox','aria-label':'Override preset easing with current graph'});override.disabled=!options.getCurve;
  const duration=el('input',{class:'sm-input',type:'number',min:'0',max:'3600',step:'.05',placeholder:'Preset timing','aria-label':'Optional duration in seconds'});
  duration.style.width='110px';
  const status=el('p',{class:'sm-operation-status',role:'status','aria-live':'polite'}),detail=el('div',{class:'sm-bake-preview'});
  let receipt:BakeReceipt|undefined=adapter?.latestReceipt?.();let restoreChosen=new Set<BakeProperty>();let restoreReviewed=false;let restoreVersion=0;
  const restoreArea=el('div',{class:'sm-owned-restore'});
  let revision=0,busy=false,disposed=false,review:BakeReview|undefined,reviewRevision=-1;
  let timingInputs=new Map<BakeProperty,{duration:HTMLInputElement;delay:HTMLInputElement;alignment:HTMLSelectElement}>();
  let reviewedCurveSignature='';
  let preset:StateMotionPreset|undefined,available:BakeProperty[]=[],chosen=new Set<BakeProperty>(),presetSignature='';
  const reviewButton=el('button',{class:'sm-btn secondary',type:'button',text:'Review keyframes','data-action':'native-bake-review'});
  const applyButton=el('button',{class:'sm-btn',type:'button',text:'Apply reviewed keyframes','data-action':'native-bake-apply'});
  const cancelButton=el('button',{class:'sm-btn secondary',type:'button',text:'Clear review','data-action':'native-bake-cancel'});
  const pairArea=el('section',{class:'sm-pair-easing','aria-label':'Ease existing keyframe pair'});
  const pairProperty=el('select',{class:'sm-input','aria-label':'Animated scalar property'});
  for(const prop of ['Scale','Rotation','Opacity'])pairProperty.append(el('option',{value:prop,text:prop}));
  pairProperty.value='Scale';
  const pairReviewButton=el('button',{class:'sm-btn secondary',type:'button',text:'Review adjacent pair','data-action':'native-pair-review'});
  const pairApplyButton=el('button',{class:'sm-btn',type:'button',text:'Ease reviewed pair','data-action':'native-pair-apply'});
  const pairClearButton=el('button',{class:'sm-btn secondary',type:'button',text:'Clear pair review','data-action':'native-pair-clear'});
  const pairStatus=el('p',{class:'sm-operation-status',role:'status','aria-live':'polite'});
  const pairDetail=el('div',{class:'sm-pair-preview'});
  let pairReview:PairBakeReview|undefined,pairVersion=0,pairReviewedVersion=-1,pairGraphSignature='';
  pairArea.append(el('h3',{text:'Ease existing keys'}),el('p',{class:'sm-small',text:'Select one normal video clip. Put the playhead strictly between two adjacent Linear keys on Scale, Rotation or Opacity. The current Curves graph inserts only interior scalar keys. Original endpoints, spatial paths and all other original keys are protected. Premiere Undo reverts one transaction.'}),pairProperty,el('div',{class:'sm-actionbar'},[pairReviewButton,pairApplyButton,pairClearButton]),pairStatus,pairDetail);
  root.append(help,source,props,el('div',{class:'sm-actionbar'},[sampling,el('label',{},[override,'Use current graph']),duration]),
    el('div',{class:'sm-actionbar'},[reviewButton,applyButton,cancelButton]),status,detail,restoreArea,pairArea);
  container.append(root);
  function updateControls(){
    const locked=busy||disposed;
    reviewButton.disabled=locked||!adapter||!preset||!chosen.size;
    applyButton.disabled=locked||!review||reviewRevision!==revision;
    cancelButton.disabled=disposed;
    sampling.disabled=locked;override.disabled=locked||!options.getCurve;duration.disabled=locked;
    for(const control of props.querySelectorAll('input,select'))(control as HTMLInputElement).disabled=locked;
    pairProperty.disabled=locked;pairReviewButton.disabled=locked||!options.getCurve||!adapter?.reviewPair;
    pairApplyButton.disabled=locked||!pairReview||pairReviewedVersion!==pairVersion||!adapter?.commitPair;
    pairClearButton.disabled=disposed;
  }
  function invalidatePair(){pairVersion++;pairReview=undefined;pairReviewedVersion=-1;pairGraphSignature='';clear(pairDetail);updateControls()}
  function invalidate(){invalidatePair();revision++;reviewedCurveSignature='';review=undefined;reviewRevision=-1;clear(detail);updateControls()}
  function refresh(){
    if(disposed)return;
    let next:StateMotionPreset|undefined;try{next=options.getPreset?.()}catch{/* unavailable */}
    const signature=next?JSON.stringify([next.presetId,next.modifiedAt,next.parameters]):'';
    if(signature!==presetSignature){presetSignature=signature;invalidate();preset=next;const c=next&&bakeCompatibility(next);available=c?.ok?c.properties:[];chosen=new Set(available);
      source.textContent=next?'Native keys · '+next.name:'Choose a preset from the library';
      clear(props);timingInputs=new Map();
      for(const property of available){
        const input=el('input',{type:'checkbox','aria-label':'Bake '+property});input.checked=true;
        input.addEventListener('change',()=>{if(input.checked)chosen.add(property);else chosen.delete(property);invalidate()});
        const laneDuration=el('input',{class:'sm-input',type:'number',min:'0',max:'3600',step:'.05',placeholder:'Default','aria-label':property+' duration seconds'});
        const laneDelay=el('input',{class:'sm-input',type:'number',min:'0',max:'3600',step:'.05',placeholder:'Default','aria-label':property+' delay seconds'});
        const laneAlignment=el('select',{class:'sm-input','aria-label':property+' alignment'});
        for(const [value,label] of [['','Preset'],['0','Clip start'],['1','Clip end'],['2','Entire clip']])laneAlignment.append(el('option',{value,text:label}));
        laneAlignment.value='';laneDuration.style.width='78px';laneDelay.style.width='78px';
        for(const control of [laneDuration,laneDelay,laneAlignment])control.addEventListener('change',invalidate);
        timingInputs.set(property,{duration:laneDuration,delay:laneDelay,alignment:laneAlignment});
        props.append(el('div',{class:'sm-timeline-lane'},[el('label',{},[input,property]),el('label',{},['Duration ',laneDuration]),el('label',{},['Delay ',laneDelay]),laneAlignment]));
      }
      if(next&&!available.length)status.textContent=c?.reason??'Preset cannot be converted to native keys.';
      else status.textContent=adapter?'Review a selection first.':'This host does not expose the required native keyframe APIs.';
    }else if(!signature)source.textContent='Choose a preset from the library';
    if(!adapter)status.textContent='Native keyframe writes require supported Premiere UXP APIs. Browser preview cannot write clips.';
    updateControls();
  }
  function renderReview(r:BakeReview){
    clear(detail);
    detail.append(el('h3',{text:r.totalKeys+' keyframes · '+r.clips.length+' clip(s)'}),el('p',{class:'sm-small',text:r.explanation}));
    for(const clip of r.clips){
      detail.append(el('h4',{text:clip.name}));
      for(const property of clip.properties){
        const keys=property.keys,last=keys[keys.length-1],middle=keys[Math.floor(keys.length/2)];
        detail.append(el('p',{class:'sm-small',text:property.property+': '+keys.length+' keys · '+format(keys[0].value)+' → '+format(middle.value)+' → '+format(last.value)}));
        // Original timeline overview: marks correspond exactly to proposed
        // source-frame key positions, not mock sequence playback.
        const marks=keys.map(k=>`<circle cx="${10+300*k.frame/Math.max(1,last.frame)}" cy="12" r="2.7" fill="#b179ee"/>`).join('');
        detail.append(svgFromString(`<svg width="100%" height="24" viewBox="0 0 320 24"><line x1="10" y1="12" x2="310" y2="12" stroke="#565064"/>${marks}</svg>`));
      }
    }
  }
  async function run(operation:()=>Promise<void>,destination=status){
    if(busy||disposed)return;busy=true;updateControls();
    try{await operation()}catch(e){if(!disposed)destination.textContent=e instanceof Error?e.message:String(e)}
    finally{busy=false;updateControls()}
  }
  reviewButton.addEventListener('click',()=>run(async()=>{
    refresh();if(!preset||!adapter||!chosen.size)throw Error('Select a compatible preset');
    invalidate();const own=revision;status.textContent='Reading selected clips and existing keyframes…';
    const curve=override.checked?options.getCurve?.():undefined;
    if(override.checked&&!curve)throw Error('No graph is available');
    const durationSeconds=duration.value.trim()===''?undefined:Number(duration.value);
    const propertyTiming:Partial<Record<BakeProperty,PropertyTiming>>={};
    for(const property of chosen){const fields=timingInputs.get(property);if(!fields)continue;
      const d=fields.duration.value.trim(),delay=fields.delay.value.trim(),align=fields.alignment.value;
      propertyTiming[property]={durationSeconds:d===''?undefined:Number(d),delaySeconds:delay===''?undefined:Number(delay),alignment:align===''?undefined:Number(align)};
    }
    const result=await adapter.review({preset,properties:[...chosen],sampling:{density:sampling.value==='every-frame'?'every-frame':'adaptive',durationSeconds,curve,propertyTiming}});
    if(disposed||own!==revision)return;
    review=result;reviewRevision=own;reviewedCurveSignature=curve?JSON.stringify(curve):'';renderReview(result);status.textContent='Review the exact clips and properties, then apply.';
  }));
  applyButton.addEventListener('click',()=>run(async()=>{
    refresh();const r=review,own=revision;
    if(!r||!adapter||reviewRevision!==own)throw Error('Review selected clips again');
    if(override.checked&&reviewedCurveSignature!==JSON.stringify(options.getCurve?.())){invalidate();throw Error('Graph changed; review selected clips again')}
    status.textContent='Applying one reviewed Premiere undo transaction…';
    const result=await adapter.commit(r,()=>!disposed&&revision===own&&(!override.checked||reviewedCurveSignature===JSON.stringify(options.getCurve?.())));
    if(disposed||revision!==own)return;
    receipt=result.receipt;renderRestore();invalidate();status.textContent='Verified '+result.count+' keyframe times, values and interpolation. Check footage in Premiere.';
  }));
  function renderRestore(){
    restoreVersion++;clear(restoreArea);restoreReviewed=false;restoreChosen=new Set(receipt?.properties??[]);
    if(!receipt||!adapter||typeof adapter.restore!=='function')return;
    const r=receipt;
    restoreArea.append(el('h3',{text:'Restore last verified bake · '+r.label}),el('p',{class:'sm-small',text:'Restore original static values for '+r.clips+' selected original clip(s). Any user-modified or extra keyframe causes refusal. This recovery receipt lasts for this panel session.'}));
    const confirm=el('button',{class:'sm-btn secondary',type:'button',text:'Review restore','data-action':'native-bake-restore-review'});
    const apply=el('button',{class:'sm-btn',type:'button',text:'Restore checked properties','data-action':'native-bake-restore'});apply.disabled=true;
    for(const property of r.properties){const box=el('input',{type:'checkbox','aria-label':'Restore '+property});box.checked=true;
      box.addEventListener('change',()=>{if(box.checked)restoreChosen.add(property);else restoreChosen.delete(property);restoreVersion++;restoreReviewed=false;apply.disabled=true});
      restoreArea.append(el('label',{},[box,property]));
    }
    confirm.addEventListener('click',()=>{restoreReviewed=restoreChosen.size>0;apply.disabled=!restoreReviewed;if(restoreReviewed)status.textContent='Restore original static '+[...restoreChosen].join(', ')+' on the reviewed '+r.clips+' clip(s).'});
    apply.addEventListener('click',()=>run(async()=>{
      if(!receipt||receipt!==r||!restoreReviewed||!restoreChosen.size)return;
      restoreReviewed=false;apply.disabled=true;const own=revision,version=restoreVersion;
      const result=await adapter!.restore(r,[...restoreChosen],()=>!disposed&&revision===own&&restoreVersion===version);
      if(disposed||revision!==own||restoreVersion!==version)return;receipt=result.receipt;renderRestore();status.textContent='Verified restored '+result.restored+' property lane(s).';
    }));
    restoreArea.append(confirm,apply);
  }
  pairProperty.addEventListener('change',()=>{invalidatePair();pairStatus.textContent='Review the adjacent pair for '+pairProperty.value+'.'});
  pairClearButton.addEventListener('click',()=>{invalidatePair();pairStatus.textContent='Pair review cleared; inspect Effect Controls if a transaction was already dispatched.'});
  pairReviewButton.addEventListener('click',()=>run(async()=>{
    invalidate();const own=pairVersion,curve=options.getCurve?.();
    if(!curve||!adapter?.reviewPair)throw Error('Current graph and native Premiere keyframe access are required');
    pairStatus.textContent='Reading original scalar keys around the playhead…';
    const result=await adapter.reviewPair({property:pairProperty.value as PairProperty,curve});
    if(disposed||own!==pairVersion)return;
    pairReview=result;pairReviewedVersion=own;pairGraphSignature=JSON.stringify(curve);
    pairDetail.append(el('h4',{text:result.clipName+' · '+result.property}),el('p',{class:'sm-small',text:'Original endpoints '+result.left.value+' → '+result.right.value+'; '+result.originalCount+' original keys remain untouched. Add '+result.keys.length+' interior frame keys.'}));
    const first=BigInt(result.left.ticks),last=BigInt(result.right.ticks);
    const marks=result.keys.map(k=>`<circle cx="${10+300*Number(BigInt(k.timeTicks)-first)/Number(last-first)}" cy="12" r="2.7" fill="#b179ee"/>`).join('');
    pairDetail.append(svgFromString(`<svg width="100%" height="24" viewBox="0 0 320 24"><line x1="10" y1="12" x2="310" y2="12" stroke="#565064"/><circle cx="10" cy="12" r="4" fill="#fff"/><circle cx="310" cy="12" r="4" fill="#fff"/>${marks}</svg>`));
    const values=[{ticks:result.left.ticks,value:result.left.value},...result.keys.map(k=>({ticks:k.timeTicks,value:Number(k.value)})),{ticks:result.right.ticks,value:result.right.value}];
    const min=Math.min(...values.map(k=>k.value)),max=Math.max(...values.map(k=>k.value)),scale=Math.max(1e-9,max-min);
    const path=values.map((k,i)=>(i?'L':'M')+(10+300*Number(BigInt(k.ticks)-first)/Number(last-first)).toFixed(3)+' '+(76-62*(k.value-min)/scale).toFixed(3)).join(' ');
    pairDetail.append(svgFromString(`<svg width="100%" height="88" viewBox="0 0 320 88"><rect x="10" y="8" width="300" height="72" fill="#201e25" stroke="#565064"/><path d="${path}" stroke="#b179ee" stroke-width="2" fill="none"/></svg>`),el('p',{class:'sm-small',text:'Proposed scalar value range '+format(min)+' to '+format(max)+'. This is the exact sampled keyframe plan, not a rendered footage preview.'}));
    pairStatus.textContent='Verify the endpoints and added-key count, then apply.';
  },pairStatus));
  pairApplyButton.addEventListener('click',()=>run(async()=>{
    const r=pairReview,own=pairVersion;
    if(!r||!adapter?.commitPair||pairReviewedVersion!==own)throw Error('Review the adjacent pair again');
    if(pairGraphSignature!==JSON.stringify(options.getCurve?.())){invalidatePair();throw Error('Graph changed; review the pair again')}
    pairStatus.textContent='Adding reviewed interior keys in one Premiere transaction…';
    try{
      const result=await adapter.commitPair(r,()=>!disposed&&own===pairVersion&&pairGraphSignature===JSON.stringify(options.getCurve?.()));
      if(disposed||own!==pairVersion)return;
      invalidatePair();pairStatus.textContent='Verified '+result.count+' new interior keys and '+result.originalCount+' unchanged original keys. Preview actual footage; Premiere Undo restores the pair.';
    }catch(e){if(!disposed&&own===pairVersion)invalidatePair();throw e}
  },pairStatus));
  // Invalidates a preflight or pending detached-key preparation. This is not
  // an Undo button: an already committed host action cannot be silently undone.
  cancelButton.addEventListener('click',()=>{invalidate();status.textContent='Review cleared. If a host write was already dispatched, inspect Effect Controls.'});
  for(const control of [sampling,override,duration])control.addEventListener('change',invalidate);
  refresh();renderRestore();
  return {refresh,dispose(){disposed=true;revision++;pairVersion++;pairReview=undefined;review=undefined;receipt=undefined;root.remove()}};
}
