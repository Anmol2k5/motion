import assert from 'node:assert/strict';
import {videoSelection} from './videoSelection.ts';
import {installDom,TestElement} from '../testing/dom.ts';
import {UxpHostBridge} from './uxpHost.ts';
import {PremiereAdapter} from './premiereAdapter.ts';
import {startPanel} from '../bootstrap.ts';
import {MemoryFs} from '../testing/memoryFs.ts';
import {PresetRepository} from '../domain/presetStorage.ts';
import {BUNDLED_PRESETS} from '../starter/bundledPresets.ts';
import {BINDINGS} from '../../../../../shared/generated/parameterBindings.ts';
let commits=0,locked=false,created=0;
const index=(id:string)=>BINDINGS.findIndex(b=>b.logicalId===id);
class PointF{constructor(public x:number,public y:number){}}
class Color{constructor(public red:number,public green:number,public blue:number,public alpha=1){}}
function effect(opacity:number){
 const values=BINDINGS.map(b=>b.nativeType==='POPUP'?Number(b.defaultVal)+1:b.nativeType==='POINT'?new PointF(50,50):b.nativeType==='ANGLE'?Number(b.defaultVal)*180/Math.PI:b.nativeType==='COLOR'?new Color(1,1,1):b.defaultVal);
 values[index('transform.opacity.a')]=opacity;
 return {values,getMatchName:async()=> 'AE.io.github.anmol2k5.statemotion.effect',getParamCount:()=>BINDINGS.length,getParam(i:number){return {
  displayName:BINDINGS[i].wireName,getStartValue:async()=>({value:{value:values[i]}}),createKeyframe(v:unknown){assert.ok(locked);return v;},createSetValueAction(v:never){assert.ok(locked);return {run:()=>values[i]=v};},
 }}};
}
const components:ReturnType<typeof effect>[]=[];
const chain={getComponentCount:()=>components.length,getComponentAtIndex:(i:number)=>components[i],createAppendComponentAction:(next:ReturnType<typeof effect>)=>({run:()=>components.push(next)}),createRemoveComponentAction:(old:ReturnType<typeof effect>)=>({run:()=>components.splice(components.indexOf(old),1)})};
let audioReads=0;
const audio={getMediaType:async()=>({toString:()=> 'audio'}),getComponentChain:async()=>{audioReads++;return chain}};
const item={getMediaType:async()=>({toString:()=> 'video'}),getComponentChain:async()=>chain};
let selected=[audio,item];
const project={getActiveSequence:async()=>({getVideoTrack:async()=>({getMediaType:async()=>({toString:()=> 'video'})}),getSelection:async()=>({getTrackItems:async()=>selected})}),
 lockedAccess:(f:()=>void)=>{locked=true;try{f();}finally{locked=false;}},
 executeTransaction:(f:any)=>{assert.ok(locked);const actions:any[]=[];f({addAction:(a:unknown)=>{actions.push(a);return true;}});actions.forEach(a=>a.run());commits++;return true;},
};
const bridge=new UxpHostBridge({Project:{getActiveProject:async()=>project},VideoFilterFactory:{createComponent:async()=>{created++;return effect(100);}},PointF,Color} as never);
const adapter=new PremiereAdapter(bridge);

const {container}=installDom(),root=container as unknown as TestElement;
const repo=new PresetRepository(new MemoryFs(),'linked');
await startPanel(container,{repo,adapter,interaction:{prompt:async()=>null,confirm:async()=>true,importPreset:async()=>null,exportPreset:async()=>false}} as never);
const cards=root.querySelectorAll('.sm-card');
assert.equal(cards.length,105);
for(const card of cards){
 const name=card.getAttribute('aria-label');
 const preset=BUNDLED_PRESETS.find(p=>p.name===name)!;
 const before=commits;
 await card.click();
 assert.equal(commits,before+1,name??'unnamed');
 assert.equal(components.length,1);
 const values=await adapter.readState((await bridge.getSelection())[0]);
 for(const [id,expected] of Object.entries(preset.parameters)){
  const actual=values.parameters[id];
  if(typeof expected==='number')assert.ok(Math.abs(Number(actual)-expected)<1e-6,name+' '+id);
  else assert.deepEqual(actual==='frameCenter'?{x:0.5,y:0.5}:actual,expected==='frameCenter'?{x:0.5,y:0.5}:expected,name+' '+id);
 }
}
assert.equal(created,1);
selected=[audio];
await cards[0].click();
assert.equal(commits,105);
assert.equal(audioReads,0);
assert.match(root.querySelector('.sm-operation-status')!.textContent,/Select a video clip/);
console.log('PASS all 105 card clicks with linked audio, single instance, readback and audio-only protection');
components.length=0;
selected=[item,audio];
const unavailable=new PremiereAdapter(new UxpHostBridge({
 Project:{getActiveProject:async()=>project},
 VideoFilterFactory:{createComponent:async()=>{throw Error('missing');}},
} as never));
const failed=await unavailable.applyPresetToSelection(BUNDLED_PRESETS[0]);
assert.equal(failed.failed.length,1);
assert.match(failed.reasons[failed.failed[0]],/Native keyframes/);
assert.equal(commits,105);

const unsupported=async():Promise<never>=>{throw Error('Unsupported host operation')};
const legacyVideo={...item,getMediaType:unsupported,createAddVideoTransitionAction:()=>assert.fail('inspection only')};
const legacyAudio={...audio,getMediaType:unsupported};
const validTrack={getVideoTrack:async()=>({getMediaType:async()=>'VIDEO'})};
assert.deepEqual(await videoSelection(validTrack,[legacyAudio,legacyVideo,item]),[legacyVideo,item]);
assert.deepEqual(await videoSelection({getVideoTrack:unsupported},[legacyAudio,legacyVideo]),[legacyVideo]);
const emptyGuid=async()=>'00000000-0000-0000-0000-000000000000';
assert.deepEqual(await videoSelection({getVideoTrack:async()=>({getMediaType:emptyGuid})},[{...audio,getMediaType:emptyGuid}]),[]);
assert.deepEqual(await videoSelection(validTrack,[{...legacyVideo,getMediaType:audio.getMediaType}]),[]);
assert.equal(audioReads,0);

// Offline clips and disabled clips must remain visible to the user without
// creating a native effect. A stale media probe must not expose private paths.
let offline=false, disabled=false,refuse=false,mediaReads=0,seqId='A';
const guarded={...item,isDisabled:async()=>disabled,getProjectItem:async()=>({
 isSequence:async()=>false,isOffline:async()=>{mediaReads++;return offline;}
})};
const guardedProject={...project,guid:'P',getActiveSequence:async()=>({
 ...await project.getActiveSequence(),guid:seqId,
 getSelection:async()=>({getTrackItems:async()=>[guarded]})
}),executeTransaction:(callback:any)=>refuse?false:project.executeTransaction(callback)};
const guardedBridge=new UxpHostBridge({Project:{getActiveProject:async()=>guardedProject},
 ClipProjectItem:{cast:(v:unknown)=>v},VideoFilterFactory:{createComponent:async()=>{created++;return effect(100);}},PointF,Color} as never);
const guardedAdapter=new PremiereAdapter(guardedBridge);
const apply=()=>guardedAdapter.applyPresetToSelection(BUNDLED_PRESETS[0]);
const oldId=(await guardedBridge.getSelection())[0].clipId;
offline=true;
assert.match((await apply()).reasons[oldId],/Relink/);
offline=false;disabled=true;
assert.match((await apply()).reasons[oldId],/Enable/);
assert.equal(created,1);
disabled=false;refuse=true;
assert.match((await apply()).reasons[oldId],/track locks/);
assert.equal(components.length,0);
assert.equal(commits,105);
refuse=false;
assert.equal((await apply()).applied.length,1);
assert.equal(components.length,1);
assert.equal(commits,106);
assert.equal(mediaReads,5);
seqId='B';
const newId=(await guardedBridge.getSelection())[0].clipId;
assert.notEqual(oldId,newId);
await assert.rejects(guardedAdapter.writeLogical({clipId:oldId},'transform.scaleX.a',1.2));
assert.equal(commits,106);
console.log('PASS disabled/offline refusal, transaction refusal, retry and sequence change with reused host proxies');
