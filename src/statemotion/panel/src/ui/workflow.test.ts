import assert from 'node:assert/strict';
import {installDom,TestElement} from '../testing/dom.ts';
import {InspectorView} from './inspector.ts';
import {PremiereAdapter} from '../host/premiereAdapter.ts';
import {transfer,groups,sameSettings} from '../domain/transfer.ts';
import {UxpHostBridge} from '../host/uxpHost.ts';
import type {ParameterValues} from '../domain/presetSchema.ts';

assert.ok(sameSettings({'transform.anchor.a':'sourceCenter'},{'transform.anchor.a':'frameCenter'}));
assert.ok(sameSettings({'transform.position.a':'frameCenter'},{'transform.position.a':{x:.5,y:.5}}));
assert.ok(!sameSettings({'transform.position.a':'frameCenter'},{'transform.position.a':{x:.51,y:.5}}));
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
const x=root.querySelector('[data-param="transform.position.a"]')!;
x.value='60';
assert.equal(commits,0);
await x.dispatch('change');
assert.deepEqual(settings.source['transform.position.a'],{x:.6,y:.5});
assert.equal(commits,1);
await root.querySelector('[data-default="transform.rotation.a"]')!.click();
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
console.log('PASS numeric position edit, clipboard routing, sequence match, stale clips and track selection');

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

const out=root.querySelector('[aria-label="Ease Out"]')!,incoming=root.querySelector('[aria-label="Ease In"]')!;
out.value='2';await out.dispatch('change');
incoming.value='4';await incoming.dispatch('change');
assert.equal(settings.source['transition.curveX1'],.42);
assert.equal(settings.source['transition.curveX2'],.36);
assert.equal(settings.source['transition.curveY2'],1);
assert.equal(out.value,'2','editing incoming must preserve outgoing');
await root.querySelector('[aria-label="Reset Ease Out"]')!.click();
assert.equal(settings.source['transition.curveX1'],1/3);
assert.equal(incoming.value,'4');
await root.querySelector('[aria-label="Reset Ease In"]')!.click();
assert.equal(settings.source['transition.curveX2'],1-1/3);
const linked=root.querySelector('[aria-label="Symmetrical Crop A"]')!;
linked.checked=true;await linked.dispatch('change');
const left=root.querySelector('[data-param="crop.left.a"]')!;
const right=root.querySelector('[data-param="crop.right.a"]')!;
const beforeCrop=commits;
left.value='12';await left.dispatch('change');
assert.equal(commits,beforeCrop+1);
assert.equal(settings.source['crop.right.a'],.12);
assert.equal(right.value,'12');
await root.querySelector('[data-default="crop.right.a"]')!.click();
assert.equal(left.value,'0');
assert.equal(right.value,'0');
assert.equal(root.querySelector('[data-param="crop.left.a"]'),left,'reset must retain view');
linked.checked=false;await linked.dispatch('change');
left.value='7';await left.dispatch('change');
assert.equal(right.value,'0');
console.log('PASS independent cubic handles and reversible linked crop in one transaction');
const offsetX=root.querySelector('[aria-label="Content Offset A X"]')!;
const offsetY=root.querySelector('[aria-label="Content Offset A Y"]')!;
assert.equal(offsetX.value,'-3.5');
const oldPivot=settings.source['transform.anchor.a'];
const pivot=typeof oldPivot==='object'?oldPivot:{x:.5,y:.5};
const prior=commits;
offsetX.value='2';await offsetX.dispatch('change');
assert.equal(commits,prior+1);
assert.equal(left.value,'1.5');assert.equal(right.value,'5.5');
const moved=settings.source['transform.anchor.a'] as {x:number,y:number};
assert.ok(Math.abs(moved.x-(pivot.x-.055))<1e-8);
assert.equal(moved.y,pivot.y);
offsetX.value='10';await offsetX.dispatch('change');
assert.equal(offsetX.value,'2');
offsetY.value='1';await offsetY.dispatch('change');
assert.equal(commits,prior+1);
linked.checked=true;await linked.dispatch('change');
const linkedCommits=commits;
offsetX.value='1';await offsetX.dispatch('change');
assert.equal(commits,linkedCommits);assert.equal(offsetX.value,'0');
console.log('PASS crop offset preserves window and anchor alignment, rejects invalid and linked edits');
linked.checked=false;await linked.dispatch('change');
for(const side of ['a','b'])for(const edge of ['left','right','top','bottom']){
 const field=root.querySelector('[data-param="crop.'+edge+'.'+side+'"]')!;
 field.value='20';await field.dispatch('change');
}
offsetX.value='5';await offsetX.dispatch('change');
offsetY.value='-4';await offsetY.dispatch('change');
const bX=root.querySelector('[aria-label="Content Offset B X"]')!;
const bY=root.querySelector('[aria-label="Content Offset B Y"]')!;
const swapAt=commits;
await root.querySelector('[aria-label="Swap A and B · Content Offset"]')!.click();
assert.equal(commits,swapAt+1);
assert.deepEqual([offsetX.value,offsetY.value,bX.value,bY.value],['0','0','5','-4']);
assert.deepEqual(settings.source['transform.anchor.b'],{x:.45,y:.54});
await root.querySelector('[aria-label="Copy B to A · Content Offset"]')!.click();
assert.deepEqual([offsetX.value,offsetY.value],['5','-4']);
await root.querySelector('[aria-label="Reset Content Offset B"]')!.click();
assert.deepEqual(settings.source['transform.anchor.b'],{x:.5,y:.5});
await root.querySelector('[aria-label="Copy A to B · Content Offset"]')!.click();
assert.deepEqual([bX.value,bY.value],['5','-4']);
console.log('PASS offset transfer, swap and reset preserve independent pivots');
