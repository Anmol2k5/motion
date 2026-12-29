import assert from 'node:assert/strict';
import {installDom,TestElement} from '../testing/dom.ts';
import {LibraryView} from './library.ts';
import {BUNDLED_PRESETS} from '../starter/bundledPresets.ts';
import {ProgressMode} from '../../../../../shared/generated/parameterIds.ts';
import type {StateMotionPreset} from '../domain/presetSchema.ts';
const {container}=installDom(),root=container as unknown as TestElement;
const library={favoritePresetIds:[],collectionIds:[],collections:{},recentlyUsed:[]};
const exit=BUNDLED_PRESETS.find(p=>p.presetId==='bundled-soft-exit')!;
const originalTags=exit.tags.slice();
const hold={...exit,presetId:'user-hold',name:'Static Opacity Example',parameters:{...exit.parameters,'transition.mode':ProgressMode.HoldA}};
const reverse={...exit,presetId:'user-reverse',name:'Reversed Example',parameters:{...exit.parameters,'transition.mode':ProgressMode.BToA}};
const reversedFade={...reverse,presetId:'user-reverse-out',name:'Reverse Transition Example',parameters:{...reverse.parameters,'transform.opacity.a':0,'transform.opacity.b':1}};
let checked=0,selection=['clip-a','clip-a'],applied:StateMotionPreset|undefined,appliedIds:string[]|undefined;
let failSnapshot=false;
const view=new LibraryView({list:async()=>[...BUNDLED_PRESETS,hold,reverse,reversedFade]} as never,()=>library,{
 getSelectionCount:()=>assert.fail('do not fall back to a separate selection count when snapshot exists'),
 getSelectionSnapshot:async()=>{checked++;if(failSnapshot)throw Error('host disconnected');return selection;},
 onApply:async(p,ids)=>{applied=p;appliedIds=ids;return {applied:ids??[],failed:[],skipped:[],reasons:{}};},
 onToggleFavorite:()=>{},onChooseKeyframe:()=>{}
});
const card=(name:string)=>root.querySelectorAll('.sm-card').find(c=>c.getAttribute('aria-label')===name);
const search=()=>root.querySelector('[aria-label="Search presets"]')!;
await view.render(container);
search().value='PIP upper right circle';await search().dispatch('input');
assert.ok(card('Portrait NE')&&card('Badge NE')&&card('Return NE'));
assert.ok(!card('Inset NE')&&!card('Portrait SW'));
search().value='bottom left rounded';await search().dispatch('input');
assert.ok(card('Inset SW')&&!card('Badge SW'));
search().value='';await search().dispatch('input');
assert.equal(root.querySelectorAll('.sm-card').length,108);
assert.equal(checked,0,'opening the gallery should not query Premiere');
assert.match(root.querySelector('.sm-presets-count')!.textContent,/108 presets/);
const section=root.querySelectorAll('.sm-group').find(s=>s.textContent.includes('Exits'))!;
await section.click();assert.equal(section.getAttribute('aria-expanded'),'false');
await root.querySelector('[aria-label="Find disappearance presets"]')!.click();
assert.equal(search().value,'disappear');assert.ok(card('Soft Exit'));
assert.ok(card('Reverse Transition Example'));
assert.equal(card('Static Opacity Example'),undefined,'held state cannot promise a disappearing transition');
assert.equal(card('Reversed Example'),undefined,'reversed fade direction is respected');
assert.equal(root.querySelectorAll('.sm-group').length,0,'search reveals results even when group was collapsed');
assert.equal(applied,undefined,'discovery is not an apply action');
await root.querySelector('[aria-label="Check selected video clips"]')!.click();
assert.equal(checked,1);assert.match(root.querySelector('.sm-selection-status')!.textContent,/1 video clip/);
selection=['clip-b','clip-b'];
await card('Soft Exit')!.click();assert.equal(applied,exit,'aliases may not mutate or substitute the preset sent to host');
assert.deepEqual(appliedIds,['clip-b'],'apply uses fresh exact deduplicated selection, not the last displayed check');
assert.deepEqual(exit.tags,originalTags);assert.match(root.textContent,/1 applied, 0 failed, 0 skipped/);
assert.equal(checked,2);
selection=[];applied=undefined;
await card('Soft Exit')!.click();assert.equal(applied,undefined);
assert.equal(root.querySelector('.sm-selection-status')!.getAttribute('data-state'),'empty');
assert.match(root.textContent,/Select a video clip/);
failSnapshot=true;selection=['clip-c'];
await card('Soft Exit')!.click();assert.equal(applied,undefined,'read failure must not allow any apply');
assert.equal(root.querySelector('.sm-selection-status')!.getAttribute('data-state'),'unknown');
failSnapshot=false;
search().value='NoMatchingPreset987';await search().dispatch('input');
assert.ok(root.querySelector('.sm-empty-library'));
await root.querySelector('[aria-label="Clear filters and search"]')!.click();
assert.equal(root.querySelectorAll('.sm-card').length,108);
await root.querySelector('[data-mode="keys"]')!.click();
assert.equal(root.querySelector('.sm-selection-strip')!.style.display,'none');
view.selectEffectMode();await view.render(container);
assert.equal(root.querySelectorAll('.sm-card').length,108);
assert.equal(root.querySelector('.sm-selection-strip')!.style.display,'');
console.log('PASS disappearance discovery, directional semantics, collapsed sections, exact fresh selection, no-write on failed/empty selection, truthful status and reset');

// The exact snapshot path must still reject a result that arrives after view
// disposal. This is not permission to apply to whichever clip is current later.
let release!:()=>void,started!:()=>void;
const pending=new Promise<void>(resolve=>release=resolve),begun=new Promise<void>(resolve=>started=resolve);
const stale=new LibraryView({list:async()=>[exit]} as never,()=>library,{
 getSelectionCount:()=>assert.fail('count fallback'),
 getSelectionSnapshot:async()=>{started();await pending;return ['old-video'];},
 onApply:()=>assert.fail('disposed snapshot cannot reach host'),onToggleFavorite:()=>{},showSelectionStrip:false
});
await stale.render(container);
assert.equal(root.querySelector('.sm-selection-strip')!.style.display,'none');
const click=root.querySelector('.sm-card')!.click();await begun;stale.dispose();release();await click;
console.log('PASS delayed exact selection cannot dispatch after disposal; shell can own selection strip');
