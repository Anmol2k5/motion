import assert from 'node:assert/strict';
import {installDom,TestElement} from '../testing/dom.ts';
import {LicenseCenterView} from './licenseCenter.ts';
import {startPanel} from '../bootstrap.ts';
import {BUNDLED_PRESETS} from '../starter/bundledPresets.ts';
import {LicenseController,type NativeLicensePort} from '../licensing/licenseController.ts';
import type {StoredActivation} from '../licensing/licenseStore.ts';
const {container}=installDom();
const root=container as unknown as TestElement;
let record:StoredActivation|null=null,cache='',calls=0,nativeCalls=0,confirmed=false;
let finishConfirm:(value:boolean)=>void;
const deviceId='0'.repeat(64),key='SM1-'+'k'.repeat(43),lease='SM1.'+'a'.repeat(60)+'.'+'b'.repeat(86),expiresAt=Math.floor(Date.now()/1000)+1200;
const grant={lease,activationToken:'SMA1-'+'x'.repeat(43),expiresAt};
const native:NativeLicensePort={
 deviceId:async()=>deviceId,installLease:async(d,l)=>{nativeCalls++;cache=l;},clearLease:async()=>{cache='';},
 inspect:async(d,l)=>cache?{status:'verified',kind:'paid',expiresAt,matchesLease:!l||l===cache}:{status:'inactive'},
};
const controller=new LicenseController({read:async()=>record,write:async r=>{record=r;},remove:async()=>{record=null;}},native,{
 activate:async(d,k)=>{assert.equal(k,key);calls++;return grant;},trial:async()=>{calls++;return grant;},renew:async()=>{calls++;return grant;},deactivate:async()=>{calls++;},
});
const view=new LicenseCenterView(controller,()=>new Promise(resolve=>{finishConfirm=resolve;}));
await view.render(container);assert.equal(calls,0);
const get=(name:string)=>root.querySelector('[data-license-action="'+name+'"]')!;
const input=root.querySelector('input')!;
assert.equal(input.getAttribute('type'),'password');assert.equal(get('activate').disabled,true);
input.value=key;await input.dispatch('input');assert.equal(get('activate').disabled,false);
await get('activate').click();
assert.equal(input.value,'');assert.equal(calls,1);assert.equal(nativeCalls,1);assert.match(root.textContent,/License verified/);assert.ok(!root.textContent.includes(key));
let release=get('deactivate').click();finishConfirm!(false);await release;assert.equal(calls,1);
release=get('deactivate').click();view.dispose();finishConfirm!(true);await release;assert.equal(calls,1,'stale confirmation could not operate after leaving view');
await view.render(container);release=get('deactivate').click();finishConfirm!(true);await release;assert.equal(calls,2);assert.match(root.textContent,/Not activated/);
const unavailable=new LicenseCenterView(undefined,async()=>true);
await unavailable.render(container);assert.match(root.textContent,/Native activation helper not connected/);assert.equal(root.querySelectorAll('input').length,0);
// Actual panel routing exposes activation and bypasses Premiere selection dependency.
const library={favoritePresetIds:[],collectionIds:[],collections:{},recentlyUsed:[]};
let reads=0;
await startPanel(container,{
 repo:{init:async()=>{},installBundled:async()=>{},list:async()=>[BUNDLED_PRESETS[0]],getLibrary:()=>library,getWarnings:()=>[]},adapter:{detectSelection:async()=>{reads++;throw Error('No Premiere selection');}},interaction:{confirm:async()=>confirmed},
} as never);
await root.querySelector('[data-tab="license"]')!.click();
assert.equal(reads,0,'opening preset library and license view must not read the native host');assert.match(root.textContent,/Native activation helper not connected/);
console.log('PASS mounted license UI, no hidden request, masked input, explicit release, stale consent and actual bootstrap routing');
