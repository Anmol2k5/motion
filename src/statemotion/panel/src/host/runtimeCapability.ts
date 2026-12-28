import {videoSelection} from './videoSelection.ts';
// Runtime presence is not proof an operation works. Diagnostics inspect API
// surfaces only, without creating actions, exporting frames, or reading media.
export type RuntimeState='present'|'missing'|'unknown';
export interface RuntimeReport {
 hostVersion:string;
 uxpVersion:string;
 runtime:RuntimeState;
 activeProject:RuntimeState;
 sequenceSelection:RuntimeState;
 lockedTransactions:RuntimeState;
 effectFactory:RuntimeState;
 compositedFrame:RuntimeState;
 sequenceNavigation:RuntimeState;
 nativeKeyframeTime:RuntimeState;
 nativeKeyframePrerequisites:RuntimeState;
 eventSubscription:RuntimeState;
 selectedItemChain:RuntimeState;
 selectedParameterAccess:RuntimeState;
 selectedParameterKeyframes:RuntimeState;
}
type HostRuntime=Record<string,any>;
const presence=(...values:unknown[]):RuntimeState=>values.every(v=>typeof v==='function')?'present':'missing';
const version=(value:unknown)=>typeof value==='string'&&/^\d+(\.\d+){1,4}$/.test(value)?value:'unknown';
export const runtimeRows=(r:RuntimeReport):[string,string][]=>[
 ['Detected Premiere version',version(r.hostVersion)],['Detected UXP runtime',version(r.uxpVersion)],
 ['Premiere module',r.runtime],['Active project',r.activeProject],
 ['Sequence selection API',r.sequenceSelection],['Locked transactions API',r.lockedTransactions],
 ['Effect factory API',r.effectFactory],['Composited frame API',r.compositedFrame],
 ['Sequence navigation API',r.sequenceNavigation],['TickTime.createWithTicks',r.nativeKeyframeTime],
 ['Native keyframe static prerequisites',r.nativeKeyframePrerequisites],['Event subscription API',r.eventSubscription],
 ['Selected video component chain',r.selectedItemChain],['Selected component parameter APIs',r.selectedParameterAccess],
 ['Selected parameter keyframe APIs',r.selectedParameterKeyframes],
].map(([label,value])=>[label,typeof value==='string'&&['present','missing','unknown'].includes(value)||version(value)!=='unknown'?value:'unknown'] as [string,string]);
export async function probeRuntimeCapabilities(loader?:(name:string)=>unknown):Promise<RuntimeReport>{
 const unknown:RuntimeReport={hostVersion:'unknown',uxpVersion:'unknown',runtime:'unknown',activeProject:'unknown',sequenceSelection:'unknown',lockedTransactions:'unknown',effectFactory:'unknown',compositedFrame:'unknown',sequenceNavigation:'unknown',nativeKeyframeTime:'unknown',nativeKeyframePrerequisites:'unknown',eventSubscription:'unknown',selectedItemChain:'unknown',selectedParameterAccess:'unknown',selectedParameterKeyframes:'unknown'};
 const load=loader??(globalThis as any).require;
 if(typeof load!=='function')return unknown;
 try{
  const {host,versions}=load('uxp') as HostRuntime;
  unknown.hostVersion=version(host?.version);
  unknown.uxpVersion=version(versions?.uxp);
 }catch{/* no usable host version */}
 let app:HostRuntime;
 try{app=load('premierepro') as HostRuntime;if(!app?.Project)return {...unknown,runtime:'missing'};}
 catch{return {...unknown,runtime:'missing'};}
 unknown.runtime=presence(app.Project.getActiveProject);
 unknown.effectFactory=presence(app.VideoFilterFactory?.createComponent);
 unknown.compositedFrame=presence(app.Exporter?.exportSequenceFrame);
 unknown.nativeKeyframeTime=presence(app.TickTime?.createWithTicks);
 unknown.nativeKeyframePrerequisites=unknown.nativeKeyframeTime==='present'&&typeof app.PointF==='function'&&typeof app.ClipProjectItem?.cast==='function'&&Number.isInteger(app.Keyframe?.INTERPOLATION_MODE_LINEAR)?'present':'missing';
 unknown.eventSubscription=presence(app.EventManager?.addGlobalEventListener,app.EventManager?.removeGlobalEventListener);
 if(unknown.runtime!=='present')return unknown;
 try{
  const project=await app.Project.getActiveProject();
  if(!project){unknown.activeProject='missing';return unknown;}
  unknown.activeProject='present';
  unknown.lockedTransactions=presence(project.lockedAccess,project.executeTransaction);
  const sequence=await project.getActiveSequence?.();
  if(!sequence)return unknown;
  unknown.sequenceSelection=presence(sequence.getSelection);
  unknown.sequenceNavigation=presence(sequence.getPlayerPosition,sequence.setPlayerPosition,sequence.getEndTime,sequence.getTimebase,app.TickTime?.createWithSeconds,app.TickTime?.createWithTicks);
  if(unknown.sequenceSelection!=='present')return unknown;
  const selection=await sequence.getSelection();
  if(!selection)return unknown;
  unknown.sequenceSelection=presence(selection.getTrackItems);
  if(unknown.sequenceSelection!=='present')return unknown;
  const items=await selection.getTrackItems();
  if(!Array.isArray(items)||!items.length)return unknown;
  const [item]=await videoSelection<HostRuntime>(sequence,items);
  if(!item){unknown.selectedItemChain='missing';return unknown;}
  const chain=await item.getComponentChain();
  unknown.selectedItemChain=presence(chain?.getComponentCount,chain?.getComponentAtIndex,chain?.createAppendComponentAction);
  if(unknown.selectedItemChain!=='present'||chain.getComponentCount()<1)return unknown;
  const component=chain.getComponentAtIndex(0);
  if(!component||typeof component.getParamCount!=='function'||typeof component.getParam!=='function'||component.getParamCount()<1)return unknown;
  const param=component.getParam(0);
  unknown.selectedParameterAccess=presence(param?.getStartValue,param?.createKeyframe,param?.createSetValueAction);
  unknown.selectedParameterKeyframes=presence(param?.getKeyframeListAsTickTimes,param?.getValueAtTime,param?.areKeyframesSupported,param?.isTimeVarying,param?.createAddKeyframeAction,param?.createSetTimeVaryingAction,param?.createSetInterpolationAtKeyframeAction);
 }catch{/* inspection itself failed; do not infer compatibility */}
 return unknown;
}
