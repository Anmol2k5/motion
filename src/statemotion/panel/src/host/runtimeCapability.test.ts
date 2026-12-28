import assert from 'node:assert/strict';
import {probeRuntimeCapabilities,runtimeRows} from './runtimeCapability.ts';
let mutation=0;
const touch=()=>{mutation++;throw Error('Diagnostic must not mutate or export')};
const param={getStartValue:touch,createKeyframe:touch,createSetValueAction:touch,getKeyframeListAsTickTimes:touch,getValueAtTime:touch,areKeyframesSupported:touch,isTimeVarying:touch,createAddKeyframeAction:touch,createSetTimeVaryingAction:touch,createSetInterpolationAtKeyframeAction:touch};
const selected={createAddVideoTransitionAction(){throw Error('Not used');},createRemoveVideoTransitionAction(){throw Error('Not used');},privateClipPath:'/Users/private.mov',getComponentChain:async()=>({getComponentCount:()=>1,getComponentAtIndex:()=>({getParamCount:()=>1,getParam:()=>param}),createAppendComponentAction:touch})};
const state=await probeRuntimeCapabilities(name=>name==='uxp'?{host:{version:'26.0.2'},versions:{uxp:'9.0.1'}}:{
 Project:{getActiveProject:async()=>({lockedAccess:touch,executeTransaction:touch,getActiveSequence:async()=>({getSelection:async()=>({getTrackItems:async()=>[selected]}),getPlayerPosition:touch,setPlayerPosition:touch,getEndTime:touch,getTimebase:touch,getFrameSize:touch})})},
 VideoFilterFactory:{createComponent:touch},Exporter:{exportSequenceFrame:touch},TickTime:{createWithTicks:touch,createWithSeconds:touch},
 PointF:class{},ClipProjectItem:{cast:touch},Keyframe:{INTERPOLATION_MODE_LINEAR:1},EventManager:{addGlobalEventListener:touch,removeGlobalEventListener:touch}
});
assert.deepEqual(state,{hostVersion:'26.0.2',uxpVersion:'9.0.1',runtime:'present',activeProject:'present',sequenceSelection:'present',lockedTransactions:'present',effectFactory:'present',compositedFrame:'present',sequenceNavigation:'present',nativeKeyframeTime:'present',nativeKeyframePrerequisites:'present',eventSubscription:'present',selectedItemChain:'present',selectedParameterAccess:'present',selectedParameterKeyframes:'present'});
assert.equal(mutation,0,'Capability detection may not mutate project state, export or inspect parameter values');
assert.doesNotMatch(JSON.stringify(runtimeRows(state)),/Users|privateClipPath|private.mov/);
const old=await probeRuntimeCapabilities(name=>name==='uxp'?{host:{version:'/private/user'},versions:{uxp:'secret'}}:{Project:{getActiveProject:async()=>({getActiveSequence:async()=>null})},TickTime:{createWithSeconds:touch}});
assert.equal(old.hostVersion,'unknown');assert.equal(old.uxpVersion,'unknown');assert.equal(old.lockedTransactions,'missing');assert.equal(old.effectFactory,'missing');assert.equal(old.nativeKeyframeTime,'missing','Seconds API alone is insufficient for actual tick-based bake');
assert.equal(old.selectedItemChain,'unknown');
assert.equal(old.nativeKeyframePrerequisites,'missing');
assert.doesNotMatch(JSON.stringify(runtimeRows({...state,hostVersion:'/Users/sensitive',runtime:'/Users/private' as never})),/Users/);
const absent=await probeRuntimeCapabilities(()=>{throw Error('no host');});assert.equal(absent.runtime,'missing');
console.log('PASS exact read-only runtime API diagnostics, real bake prerequisites, no paths, and fail-closed absence');
