import assert from 'node:assert/strict';
import {installDom,TestElement} from '../testing/dom.ts';
import {startPanel} from '../bootstrap.ts';
import {BUNDLED_PRESETS} from '../starter/bundledPresets.ts';
const {container}=installDom(),root=container as unknown as TestElement;
const lib={favoritePresetIds:[],collectionIds:[],collections:{},recentlyUsed:[]};
let hostWrites=0;
const repo={init:async()=>{},installBundled:async()=>{},list:async()=>BUNDLED_PRESETS,getLibrary:()=>lib,updateLibrary:async()=>{},getWarnings:()=>[]};
const adapter={detectSelection:async()=>{throw Error('native host unavailable');},applyPresetToSelection:async()=>{hostWrites++;}};
const interaction={prompt:async()=>null,confirm:async()=>false,importPreset:async()=>null,exportPreset:async()=>false};
await startPanel(container,{repo,adapter,interaction} as never);
assert.equal(root.querySelectorAll('.sm-card').length,105,'Preset library remains accessible when native effect inspection fails');
await root.querySelector('[data-mode="keys"]')!.click();assert.equal(root.querySelectorAll('.sm-card').length,57);
const card=root.querySelector('.sm-card')!,name=card.getAttribute('aria-label')!;
await card.click();assert.equal(hostWrites,0,'Selecting a keyframe candidate cannot apply the native effect');
assert.ok(root.textContent.includes(name));assert.ok(root.querySelector('[data-action="native-bake-review"]'));
assert.ok(root.querySelector('[data-action="native-bake-apply"]')!.disabled,'Absent host must not allow application');
await root.querySelector('[data-tab="curves"]')!.click();
assert.ok(root.querySelector('[aria-label="Advanced curve editor"]'));
await root.querySelector('[data-action="curve-add"]')!.click();
assert.equal(root.querySelector('[aria-label="Selected knot"]')!.querySelectorAll('option').length,3);
await root.querySelector('[data-tab="timeline"]')!.click();
assert.ok(root.textContent.includes(name));
await root.querySelector('[data-action="choose-keyframe-preset"]')!.click();
assert.equal(root.querySelectorAll('.sm-card').length,57);
await root.querySelector('[data-tab="curves"]')!.click();
assert.equal(root.querySelector('[aria-label="Selected knot"]')!.querySelectorAll('option').length,3,'curve document persists between views');
console.log('PASS production bootstrap wires unified preset mode, nonwriting reviewed timeline and retained curves while native host unavailable');
// A verified adapter-owned receipt survives leaving Timeline, but approval
// does not: switching tabs requires explicit fresh restore review.
let receipt:any={label:'Fixture bake',properties:['Scale'],clips:1},restores=0;
const sessionAdapter={
 latestReceipt:()=>receipt,
 restore:async(r:unknown,properties:string[],current:()=>boolean)=>{
  assert.equal(r,receipt);assert.deepEqual(properties,['Scale']);assert.ok(current());
  restores++;receipt=undefined;return {verified:true,receipt,restored:1};
 },
};
await startPanel(container,{repo,adapter,interaction,nativeBakeAdapter:sessionAdapter} as never);
await root.querySelector('[data-tab="timeline"]')!.click();
assert.ok(root.textContent.includes('Fixture bake'));
await root.querySelector('[data-action="native-bake-restore-review"]')!.click();
assert.equal(root.querySelector('[data-action="native-bake-restore"]')!.disabled,false);
await root.querySelector('[data-tab="curves"]')!.click();
await root.querySelector('[data-tab="timeline"]')!.click();
assert.equal(restores,0);assert.equal(root.querySelector('[data-action="native-bake-restore"]')!.disabled,true,'stale review must not survive');
await root.querySelector('[data-action="native-bake-restore-review"]')!.click();
await root.querySelector('[data-action="native-bake-restore"]')!.click();
assert.equal(restores,1);
await root.querySelector('[data-tab="library"]')!.click();await root.querySelector('[data-tab="timeline"]')!.click();
assert.equal(root.querySelector('[data-action="native-bake-restore"]'),null,'restored receipt cleared from session adapter');
console.log('PASS verified bake receipt survives tab routing; restore approval never survives');
