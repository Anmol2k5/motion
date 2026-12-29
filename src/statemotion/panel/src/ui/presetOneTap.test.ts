// Production card click -> bootstrap -> PremiereAdapter -> UxpHostBridge.
// Synthetic Adobe project/component API only; not a real Premiere host test.
import assert from 'node:assert/strict';
import {installDom,TestElement} from '../testing/dom.ts';
import {startPanel} from '../bootstrap.ts';
import {PremiereAdapter} from '../host/premiereAdapter.ts';
import {UxpHostBridge} from '../host/uxpHost.ts';
import {BUNDLED_PRESETS} from '../starter/bundledPresets.ts';
import {BINDINGS} from '../../../../../shared/generated/parameterBindings.ts';
import {canonicalDefault} from '../domain/parameterValues.ts';
import {toNative} from '../host/valueConversion.ts';

const {container}=installDom(),root=container as unknown as TestElement;
const MATCH='AE.io.github.anmol2k5.statemotion.effect';
class PointF {constructor(public x:number,public y:number){}}
class Color {constructor(public red:number,public green:number,public blue:number,public alpha=1){}}
let locked=false,transactions=0,creates=0,selected:any[]=[];
function newEffect(){
 const values=BINDINGS.map(b=>b.nativeType==='POPUP'?b.defaultVal+1:b.nativeType==='POINT'?new PointF(50,50):b.nativeType==='ANGLE'?b.defaultVal*180/Math.PI:b.nativeType==='COLOR'?new Color(1,1,1):b.defaultVal);
 return {values,async getMatchName(){return MATCH;},getParamCount(){return BINDINGS.length;},getParam(i:number){
   return {displayName:BINDINGS[i].wireName,async getStartValue(){return {value:{value:values[i]}};},
     createKeyframe(value:any){assert.ok(locked);return {value:{value}};},
     createSetValueAction(key:any){assert.ok(locked);return {run:()=>{values[i]=key.value.value;}};}};
 }};
}
function newClip(){
 const components:ReturnType<typeof newEffect>[]=[];
 const chain={getComponentCount:()=>components.length,getComponentAtIndex:(i:number)=>components[i],createAppendComponentAction:(effect:ReturnType<typeof newEffect>)=>{assert.ok(locked);return {run:()=>components.push(effect)};},createRemoveComponentAction:(effect:ReturnType<typeof newEffect>)=>{assert.ok(locked);return {run:()=>components.splice(components.indexOf(effect),1)};}};
 return {components,createAddVideoTransitionAction(){throw Error('Not used');},createRemoveVideoTransitionAction(){throw Error('Not used');},async getComponentChain(){return chain;}};
}
let afterSelectionRead:(()=>void|Promise<void>)|undefined;
const sequence={async getSelection(){return {async getTrackItems(){
 const observed=selected.slice(),hook=afterSelectionRead;afterSelectionRead=undefined;
 await hook?.();return observed;
}};}};
const project={guid:'one-click-fixture',async getActiveSequence(){return sequence;},lockedAccess(callback:()=>void){assert.ok(!locked);locked=true;try{callback();}finally{locked=false;}},executeTransaction(callback:(compound:any)=>void){assert.ok(locked);const actions:any[]=[];callback({addAction(action:any){actions.push(action);return true;}});for(const action of actions)action.run();transactions++;return true;}};
const runtime={Project:{async getActiveProject(){return project;}},VideoFilterFactory:{async createComponent(match:string){assert.equal(match,MATCH);creates++;return newEffect();}},PointF,Color};
const adapter=new PremiereAdapter(new UxpHostBridge(runtime as never));
let lib={favoritePresetIds:[] as string[],collectionIds:[] as string[],collections:{},recentlyUsed:[] as string[]};
const repo={init:async()=>{},installBundled:async()=>{},getLibrary:()=>lib,list:async()=>BUNDLED_PRESETS,getWarnings:()=>[],updateLibrary:async(fn:any)=>{lib=fn(lib);}};
const interaction={prompt:async()=>null,confirm:async()=>false,importPreset:async()=>null,exportPreset:async()=>false};
await startPanel(container,{repo,adapter,interaction,nativeBakeAdapter:null} as never);
const card=(name:string)=>{const c=root.querySelectorAll('.sm-card').find(x=>x.getAttribute('aria-label')===name);assert.ok(c,'Missing card '+name);return c;};
assert.equal(root.querySelectorAll('.sm-card').length,105);
await card('Soft Exit').click();
assert.equal(creates,0,'No selected clip, no insertion');
assert.equal(transactions,0);
assert.match(root.textContent,/Select a video clip/);
const ix=(id:string)=>BINDINGS.findIndex(b=>b.logicalId===id);
const native=(effect:ReturnType<typeof newEffect>,id:string)=>effect.values[ix(id)];
const same=(actual:any,expected:any,label:string)=>{
 if(typeof expected==='object'&&expected!==null){assert.deepEqual(JSON.parse(JSON.stringify(actual)),expected,label);}
 else if(typeof expected==='number')assert.ok(Math.abs(actual-expected)<1e-8,label+': '+actual+' != '+expected);
 else assert.equal(actual,expected,label);
};
for(const linked of [false,true])for(const preset of BUNDLED_PRESETS){
 const clip=newClip(), audio=newClip();
 const {createAddVideoTransitionAction:_a,createRemoveVideoTransitionAction:_r,...audioTrackItem}=audio;
 selected=linked?[audioTrackItem,clip]:[clip];
 const before=transactions,createdBefore=creates;
 // A single actual production UI click must attach native effect and write parameters.
 await card(preset.name).click();
 assert.match(root.textContent,/1 applied, 0 failed, 0 skipped/,preset.name);
 assert.equal(transactions,before+1,preset.name+' must commit only one undo transaction');
 assert.equal(creates,createdBefore+1,preset.name+' fresh clip must create one effect');
 assert.equal(clip.components.length,1);
 assert.equal(audio.components.length,0,'Leave linked audio unchanged');
 assert.equal(lib.recentlyUsed[0],preset.presetId);
 const effect=clip.components[0];
 for(const b of BINDINGS.filter(x=>x.stateOwnership!=='metadata')){
  const value=preset.parameters[b.logicalId]??canonicalDefault(b.logicalId);
  let expected:any=toNative(b.logicalId,value!,b);
  if(b.nativeType==='COLOR'){const s=String(value);expected={red:parseInt(s.slice(1,3),16)/255,green:parseInt(s.slice(3,5),16)/255,blue:parseInt(s.slice(5,7),16)/255,alpha:1};}
  same(native(effect,b.logicalId),expected,preset.name+' '+b.logicalId);
 }
}
const exitClip=newClip();selected=[exitClip];
await card('Soft Exit').click();
assert.equal(native(exitClip.components[0],'transform.opacity.a'),100);
assert.equal(native(exitClip.components[0],'transform.opacity.b'),0);
assert.equal(native(exitClip.components[0],'transform.scaleX.b'),90);
const before=creates;
await card('Quiet Fade').click();
assert.equal(creates,before,'Reapplying a preset must reuse one owned effect');
assert.equal(exitClip.components.length,1);
assert.equal(native(exitClip.components[0],'transform.opacity.a'),0);
assert.equal(native(exitClip.components[0],'transform.opacity.b'),100);
assert.equal(native(exitClip.components[0],'transform.scaleX.b'),100,'Previous scale must be cleared');
console.log('PASS 105/105 single-video plus 105/105 linked A/V one-click preset card applications through production UXP bridge (synthetic host); fresh effect, atomic params, no selection, replacement and exit/fade endpoints');

// A timeline click commonly selects both linked media track items. Audio exposes
// component append methods too; it must never receive a video effect.
const linkedVideo=newClip(), linkedAudio=newClip();
const {createAddVideoTransitionAction:_add,createRemoveVideoTransitionAction:_remove,...audioOnly}=linkedAudio;
selected=[audioOnly,linkedVideo];
const linkedBefore=transactions, linkedCreates=creates;
await card('Soft Exit').click();
assert.match(root.textContent,/1 applied, 0 failed, 0 skipped/);
assert.equal(transactions,linkedBefore+1);
assert.equal(creates,linkedCreates+1);
assert.equal(linkedVideo.components.length,1);
assert.equal(linkedAudio.components.length,0,'Never append a video effect to linked audio');
selected=[audioOnly];
await card('Soft Exit').click();
assert.equal(transactions,linkedBefore+1);
assert.equal(creates,linkedCreates+1);
assert.match(root.textContent,/Select a video clip/);
console.log('PASS linked A/V and audio-only one-click select the video only');

// Changing selection after the UI's exact snapshot may never redirect a preset.
// The native adapter must fence the originally observed clip ids independently.
const staleOriginal=newClip(),newSelection=newClip();
selected=[staleOriginal];afterSelectionRead=()=>{selected=[newSelection];};
const staleBefore=transactions,staleCreates=creates;
await card('Soft Exit').click();
assert.match(root.textContent,/0 applied, 1 failed, 0 skipped/,'Finishing with a changed selection must report failure');
assert.equal(transactions,staleBefore);
assert.equal(creates,staleCreates);
assert.equal(staleOriginal.components.length,0);
assert.equal(newSelection.components.length,0,'Never redirect stale intent to a newly selected clip');

// A second card click and a keyboard repeat while selection is still pending
// must not queue competing operations in the native host.
const duplicateClip=newClip();selected=[duplicateClip];
let release!:()=>void,started!:()=>void;
const wait=new Promise<void>(resolve=>release=resolve),begun=new Promise<void>(resolve=>started=resolve);
afterSelectionRead=async()=>{started();await wait;};
const duplicateBefore=transactions,duplicateCreates=creates;
const firstClick=card('Soft Exit').click();await begun;
await card('Quiet Fade').click();
await card('Soft Exit').dispatch('keydown',{key:'Enter'});
release();await firstClick;
assert.equal(transactions,duplicateBefore+1);
assert.equal(creates,duplicateCreates+1);
assert.equal(duplicateClip.components.length,1);
assert.equal(native(duplicateClip.components[0],'transform.opacity.a'),100);
assert.equal(native(duplicateClip.components[0],'transform.opacity.b'),0);
console.log('PASS production exact clip snapshot rejects stale selection, duplicate clicks/keys do not queue host writes');