import assert from 'node:assert/strict';
import {installDom,TestElement} from '../testing/dom.ts';
import {mountNativeBakePanel} from './nativeBakePanel.ts';
import {linearCurve,insertKnot} from '../domain/advancedCurve.ts';
const {container}=installDom(),root=container as unknown as TestElement;
let preset:any={presetId:'fixture',modifiedAt:'today',name:'Scale',parameters:{'transform.scaleX.b':2,'transform.scaleY.b':2}};
let currentCurve=linearCurve(),reviewCalls:any[]=[],commits=0,pairReviews=0,pairCommits=0;
const adapter:any={
 async review(request:any){reviewCalls.push(request);return {clips:[{name:'Fixture clip',properties:[{property:'Scale',keys:[{timeTicks:'0',value:100,frame:0},{timeTicks:'10',value:200,frame:1}]}]}],totalKeys:2,explanation:'Fixture review'}},
 async commit(_review:any,current:()=>boolean){assert.ok(current());commits++;return {verified:true,count:2}},
 async reviewPair(request:any){pairReviews++;return {clipName:'Fixture pair',property:request.property,left:{ticks:'0',value:100,interpolation:0},right:{ticks:'20',value:200,interpolation:0},originalCount:3,keys:[{timeTicks:'10',value:125,frame:1}]}},
 async commitPair(_review:any,current:()=>boolean){assert.ok(current());pairCommits++;return {verified:true,count:1,originalCount:3}}
};
const panel=mountNativeBakePanel(container,{getPreset:()=>preset,getCurve:()=>currentCurve,adapter});
const action=(id:string)=>root.querySelector('[data-action="'+id+'"]')!;
assert.equal(action('native-bake-apply').disabled,true);
await action('native-bake-review').dispatch('click');assert.equal(reviewCalls.length,1);assert.equal(commits,0);
await action('native-bake-apply').dispatch('click');assert.equal(commits,1);assert.equal(action('native-bake-apply').disabled,true);
const delay=root.querySelector('[aria-label="Scale delay seconds"]')!;delay.value='1.25';await delay.dispatch('change');
await action('native-bake-review').dispatch('click');assert.equal(reviewCalls[1].sampling.propertyTiming.Scale.delaySeconds,1.25);
await action('native-bake-cancel').dispatch('click');assert.equal(action('native-bake-apply').disabled,true);
const override=root.querySelector('[aria-label="Override preset easing with current graph"]')!;override.checked=true;await override.dispatch('change');
await action('native-bake-review').dispatch('click');currentCurve=insertKnot(currentCurve,.5);
await action('native-bake-apply').dispatch('click');assert.equal(commits,1,'stale graph cannot commit');
await action('native-bake-review').dispatch('click');preset={...preset,modifiedAt:'later'};panel.refresh();
assert.equal(action('native-bake-apply').disabled,true,'changed preset invalidates review');
assert.equal(action('native-pair-apply').disabled,true);
await action('native-pair-review').dispatch('click');assert.equal(pairReviews,1);assert.equal(pairCommits,0);
await action('native-pair-apply').dispatch('click');assert.equal(pairCommits,1);
await action('native-pair-review').dispatch('click');currentCurve=insertKnot(currentCurve,.25);
await action('native-pair-apply').dispatch('click');assert.equal(pairCommits,1,'changed graph invalidates pair');
await action('native-pair-review').dispatch('click');await action('native-pair-clear').dispatch('click');assert.equal(action('native-pair-apply').disabled,true);
panel.dispose();assert.equal(root.children.length,0);
console.log('PASS native bake mounted UI: explicit review/apply, editable per-property offsets, cancel and stale graph/preset fencing');
