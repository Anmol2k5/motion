import assert from 'node:assert/strict';
import {installDom,TestElement} from '../testing/dom.ts';
import {startPanel} from '../bootstrap.ts';
import {BUNDLED_PRESETS} from '../starter/bundledPresets.ts';
const {container}=installDom(),root=container as unknown as TestElement;let saved=0,selected=true,applies=0;
const library={favoritePresetIds:[],collectionIds:[],collections:{},recentlyUsed:[]};
const repo={init:async()=>{},installBundled:async()=>{},getLibrary:()=>library,list:async()=>[BUNDLED_PRESETS[0]],getWarnings:()=>[],saveLibrary:async()=>{saved++;}};
const adapter={detectSelection:async()=>({supported:selected?[{clipId:'a'}]:[],unsupported:[]}),getContract:async()=>({schemaVersion:1,bindingRevision:6,parameterCount:72}),applyPresetToSelection:async()=>{applies++;return {applied:[],failed:['a'],skipped:[],reasons:{a:'failed'}};}};
const interaction={prompt:async()=>null,confirm:async()=>false,importPreset:async()=>null,exportPreset:async()=>false};
await startPanel(container,{repo,adapter,interaction} as never);await root.querySelector('.sm-card')!.click();
assert.equal(saved,0,'failed apply must not update recent history');
await root.querySelector('[data-tab="diagnostics"]')!.click();assert.match(root.textContent,/1 failed/);assert.match(root.textContent,/compatible/);
console.log('PASS failed apply history and live diagnostics');
selected=false;await root.querySelector('[data-tab="library"]')!.click();selected=true;
await root.querySelector('.sm-card')!.click();assert.equal(applies,2,'new selection must be detected when applying without a tab refresh');


 // The production shell remains browseable during a pending read, keeps the
 // selected-video status current, and passes exact video IDs into one tap.
 let resolveOld!:(value:any)=>void,firstRead=true,unsubscribed=0;
 let currentSelection={supported:[{clipId:'new-a'}],unsupported:[{clipId:'new-b'}]},oldListener:(()=>void)|undefined;
 let failContext=false;const submissions:string[][]=[];
 const shellAdapter={
  detectSelection:async()=>{
   if(firstRead){firstRead=false;return await new Promise(resolve=>resolveOld=resolve);}
   if(failContext)throw Error('unavailable');
   return currentSelection;
  },
  getContract:async()=>({schemaVersion:1,bindingRevision:6,parameterCount:72}),
  readState:async()=>({parameters:{}}),
  watchChanges:(listener:()=>void)=>{oldListener??=listener;return()=>{unsubscribed++;};},
  applyPresetToSelection:async(_preset:unknown,ids:string[])=>{
   submissions.push(ids);return {applied:ids,failed:[],skipped:[],reasons:{}};
  },
 };
 const shellRepo={...repo,updateLibrary:async()=>{}};
 await startPanel(container,{repo:shellRepo,adapter:shellAdapter,interaction,nativeBakeAdapter:null} as never);
 const badge=()=>root.querySelector('.sm-status-chip')!;
 assert.ok(root.querySelector('.sm-card'),'preset browsing must not depend on a host read');
 assert.equal(firstRead,true,'opening the preset library must not implicitly read host selection');
 assert.equal(badge().getAttribute('data-state'),'idle');
 const pendingRead=root.querySelector('[data-action="refresh-selection-context"]')!.click();
 assert.equal(badge().getAttribute('data-state'),'checking');
 await root.querySelector('[data-action="refresh-selection-context"]')!.click();
 assert.match(badge().textContent,/2 video clips selected/);
 assert.match(badge().textContent,/1 compatible/);
 resolveOld({supported:[{clipId:'OLD'}],unsupported:[]});
 await pendingRead;
 assert.match(badge().textContent,/2 video clips selected/,'late status receipt must not overwrite current selection');
 await root.querySelector('[data-tab="license"]')!.click();
 oldListener!();await new Promise(resolve=>setTimeout(resolve,160));
 assert.equal(badge().getAttribute('data-state'),'idle','license view must not auto-read native selection after an event');
 await root.querySelector('[data-tab="library"]')!.click();
 assert.equal(root.querySelector('.sm-selection-strip')!.style.display,'none','mounted library keeps compact single selection status row');
 await root.querySelector('.sm-card')!.click();
 assert.deepEqual(submissions,[['new-a','new-b']],'one tap fences both compatible and not-yet-compatible selected video clips');
 assert.match(root.querySelector('.sm-global-result')!.textContent,/2 applied, 0 failed/);
 assert.equal(root.querySelector('[data-action="edit-current-selection"]')!.disabled,false);
 await root.querySelector('[data-action="edit-current-selection"]')!.click();
 assert.equal(root.querySelector('[data-tab="inspector"]')!.getAttribute('aria-selected'),'true');
 assert.ok(root.querySelector('.sm-preview-title'));
 // Empty state CTA explicitly returns to effect presets.
 currentSelection={supported:[],unsupported:[]};
 await root.querySelector('[data-action="refresh-selection-context"]')!.click();
 assert.ok(root.querySelector('[data-action="browse-presets"]'));
 await root.querySelector('[data-action="browse-presets"]')!.click();
 assert.equal(root.querySelector('[data-tab="library"]')!.getAttribute('aria-selected'),'true');
 await root.querySelector('.sm-card')!.click();assert.equal(submissions.length,1,'no selected video cannot write');
 failContext=true;
 await root.querySelector('[data-action="refresh-selection-context"]')!.click();
 assert.equal(badge().getAttribute('data-state'),'unavailable');
 assert.equal(root.querySelector('[data-action="edit-current-selection"]')!.disabled,true);
 const obsolete=oldListener!,beforeUnmount=unsubscribed;
 await startPanel(container,{repo:shellRepo,adapter,interaction,nativeBakeAdapter:null} as never);
 assert.equal(unsubscribed,beforeUnmount+1,'reinitializing the panel detaches earlier selection watcher');
 obsolete();await new Promise(resolve=>setTimeout(resolve,160));
 assert.equal(root.querySelectorAll('.sm-panel-header').length,1);
 console.log('PASS live shell, exact one-tap video snapshot, stale status isolation, edit CTA, empty selection and remount cleanup');


 let created=0,captureName:string|null=null;
 const captureAdapter={
  detectSelection:async()=>({supported:[{clipId:'source-video'}],unsupported:[]}),
  getContract:async()=>({schemaVersion:1,bindingRevision:6,parameterCount:72}),
  readState:async()=>({parameters:{'transform.opacity.a':1}}),
 };
 const captureRepo={...repo,create:async(preset:any)=>{assert.equal(preset.name,captureName);created++;}};
 await startPanel(container,{repo:captureRepo,adapter:captureAdapter,
  interaction:{...interaction,prompt:async()=>captureName},nativeBakeAdapter:null} as never);
 const operation=()=>root.querySelector('.sm-operation-status')!.textContent;
 await root.querySelector('[data-action="capture-preset"]')!.click();
 assert.equal(created,0);assert.match(operation(),/Preset capture canceled/);
 await root.querySelector('[data-tab="manage"]')!.click();
 await root.querySelector('[data-action="capture"]')!.click();
 assert.equal(created,0);assert.match(operation(),/Preset capture canceled/);
 captureName='Verified capture';
 await root.querySelector('[data-action="capture"]')!.click();
 assert.equal(created,1);assert.match(operation(),/Preset captured/);
 captureName='Another capture';
 await root.querySelector('[data-tab="library"]')!.click();
 await root.querySelector('[data-action="capture-preset"]')!.click();
 assert.equal(created,2);assert.match(operation(),/Preset captured/);
 console.log('PASS production capture receipts in Presets and Organize; canceled naming never claims Saved');
