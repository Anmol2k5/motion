import assert from 'node:assert/strict';
import {installDom,TestElement} from '../testing/dom.ts';
import {InspectorView} from './inspector.ts';
import {PremiereAdapter} from '../host/premiereAdapter.ts';
import {transfer,groups} from '../domain/transfer.ts';
import {UxpHostBridge} from '../host/uxpHost.ts';
import type {ParameterValues} from '../domain/presetSchema.ts';

const initial={'transform.position.a':{x:.5,y:.5},'transform.opacity.a':.4,'transform.opacity.b':.8,'transition.durationSeconds':1};
const settings:Record<string,ParameterValues>={source:{...initial},match:{...initial},other:{...initial,'transform.opacity.a':.2}};
const clips=Object.keys(settings).map(clipId=>({clipId}));
let selected=[clips[0]],commits=0;
const adapter=new PremiereAdapter({
 getSelection:async()=>selected,sequenceClips:async()=>clips,selectClips:async c=>{selected=c;},
 hasStateMotionEffect:async()=>true,getContract:async()=>({schemaVersion:1,parameterCount:72,bindingRevision:6}),
 readLogical:async(c,id)=>settings[c.clipId][id],writeLogical:async(c,id,v)=>{settings[c.clipId][id]=v;},
 enumerateParamIndex:async()=>0,beginUndo:async()=>{},endUndo:async()=>{commits++;},cancelUndo:async()=>{},
 removeEffect:async()=>{},applyEffect:async()=>{},
});
const {container,document}=installDom(),root=container as unknown as TestElement;
const action=(name:string)=>root.querySelector('[data-action="'+name+'"]')!.click();
const view=new InspectorView(adapter);
await view.render(container);
await action('find');
assert.match(root.textContent,/1 other matching/);
await action('copy');
const stage=root.querySelector('.sm-stage')!;
await root.querySelector('.sm-playback')!.querySelectorAll('button')[2].click();
await stage.dispatch('mousedown',{clientX:100,clientY:50});
await document.dispatch('mousemove',{clientX:120,clientY:50});
assert.equal(commits,0);
await document.dispatch('mouseup',{clientX:120,clientY:50});
assert.deepEqual(settings.source['transform.position.a'],{x:.6,y:.5});
assert.equal(commits,1);
await action('update-matches');
assert.deepEqual(selected,[clips[0],clips[1]]);
assert.deepEqual(settings.match,settings.source);
assert.equal(settings.other['transform.opacity.a'],.2);
await action('refresh');
await action('paste-A → B');
assert.equal(settings.match['transform.opacity.b'],.4);
assert.deepEqual(settings.match['transform.position.b'],initial['transform.position.a']);
assert.deepEqual(transfer(initial,'All',new Set(['transition'])),{'transition.durationSeconds':1});
assert.deepEqual(transfer(initial,'B → A',new Set(groups)),{'transform.opacity.a':.8});
const stale=await adapter.paste([clips[1]],{'transform.opacity.a':1},initial);
assert.deepEqual(stale.failed,['match']);
assert.equal(settings.match['transform.opacity.a'],.4);
await assert.rejects(()=>adapter.selectMatches(clips[0],[clips[1]],initial),/changed/);
const selectedItems:unknown[]=[];
const sequence={getVideoTrackCount:async()=>2,getVideoTrack:async(index:number)=>({getTrackItems:()=>[clips[index]]}),setSelection:()=>true};
const bridge=new UxpHostBridge({Project:{getActiveProject:async()=>({getActiveSequence:async()=>sequence})},Constants:{TrackItemType:{CLIP:1}},
 TrackItemSelection:{createEmptySelection:(fn:any)=>fn({addItem:(item:unknown)=>!!selectedItems.push(item)})}} as never);
const items=await bridge.sequenceClips();
await bridge.selectClips(items);
assert.deepEqual(selectedItems,clips.slice(0,2));
console.log('PASS preview drag, clipboard routing, sequence match, stale clips and track selection');

let installed=false,attempts=0;
const blank=new PremiereAdapter({
 getSelection:async()=>[clips[0]],hasStateMotionEffect:async()=>installed,
 getContract:async()=>installed?{schemaVersion:1,bindingRevision:6,parameterCount:72}:null,
 beginUndo:async()=>{},endUndo:async()=>{},cancelUndo:async()=>{},
 applyEffect:async()=>{installed=true;attempts++;},
} as never);
assert.deepEqual((await blank.addMissing(clips)).applied,['source']);
assert.deepEqual((await blank.addMissing([clips[0]])).skipped,['source']);
assert.equal(attempts,1);
const ease=root.querySelector('[data-param="transition.easing"]')!;
ease.value='6';await ease.dispatch('change');
assert.equal(root.querySelector('.sm-curve-h1')!.getAttribute('visibility'),'hidden');
const bouncePath=root.querySelector('.sm-curve-path')!.getAttribute('d')!;
assert.ok(bouncePath.includes('L'));
ease.value='4';await ease.dispatch('change');
assert.equal(root.querySelector('.sm-curve-h1')!.getAttribute('visibility'),'visible');
assert.notEqual(root.querySelector('.sm-curve-path')!.getAttribute('d'),bouncePath);
console.log('PASS add missing effect once and switch between sampled and editable easing');
for(const id of ['anticipation','overshoot']){
 const slider=root.querySelector('[aria-label="'+id[0].toUpperCase()+id.slice(1)+' percent"]')!;
 const before=commits;
 slider.value='20';await slider.dispatch('input');assert.equal(commits,before);
 await slider.dispatch('change');assert.equal(settings.source['transition.'+id],.2);
 assert.equal(commits,before+1);
}
console.log('PASS percentage controls commit normalized values once on release');
