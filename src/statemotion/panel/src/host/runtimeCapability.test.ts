import assert from 'node:assert/strict';
import {probeRuntimeCapabilities} from './runtimeCapability.ts';
let mutation=0;
const state=await probeRuntimeCapabilities(name=>name==='uxp'?{host:{version:'26.0.2'}}:{
 Project:{getActiveProject:async()=>({lockedAccess:()=>{mutation++;},executeTransaction:()=>{mutation++;},getActiveSequence:async()=>({getSelection:()=>{mutation++;}})})},
 VideoFilterFactory:{createComponent:()=>{mutation++;}},Exporter:{exportSequenceFrame:()=>{mutation++;}},TickTime:{createWithSeconds:()=>{mutation++;}}
});
assert.deepEqual(state,{hostVersion:'26.0.2',runtime:'present',activeProject:'present',sequenceSelection:'present',lockedTransactions:'present',effectFactory:'present',compositedFrame:'present',nativeKeyframeTime:'present'});
assert.equal(mutation,0,'Capability detection may not mutate Adobe project state');
const old=await probeRuntimeCapabilities(name=>name==='uxp'?{host:{version:'/private/user'}}:{Project:{getActiveProject:async()=>({getActiveSequence:async()=>null})}});
assert.equal(old.hostVersion,'unknown');assert.equal(old.lockedTransactions,'missing');assert.equal(old.effectFactory,'missing');assert.equal(old.nativeKeyframeTime,'missing');
const absent=await probeRuntimeCapabilities(()=>{throw Error('no host');});assert.equal(absent.runtime,'missing');
console.log('PASS runtime capability inspection is read-only, privacy-safe and fails closed');
