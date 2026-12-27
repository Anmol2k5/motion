// Runtime presence is not proof an operation works. The diagnostics section
// reports only discovered API surfaces; actual host acceptance remains separate.
export type RuntimeState='present'|'missing'|'unknown';
export interface RuntimeReport {
 hostVersion:string;
 runtime:RuntimeState;
 activeProject:RuntimeState;
 sequenceSelection:RuntimeState;
 lockedTransactions:RuntimeState;
 effectFactory:RuntimeState;
 compositedFrame:RuntimeState;
 nativeKeyframeTime:RuntimeState;
}
type HostRuntime=Record<string,any>;
const presence=(...values:unknown[]):RuntimeState=>values.every(v=>typeof v==='function')?'present':'missing';
export async function probeRuntimeCapabilities(loader?:(name:string)=>unknown):Promise<RuntimeReport>{
 const unknown:RuntimeReport={hostVersion:'unknown',runtime:'unknown',activeProject:'unknown',sequenceSelection:'unknown',lockedTransactions:'unknown',effectFactory:'unknown',compositedFrame:'unknown',nativeKeyframeTime:'unknown'};
 const load=loader??(globalThis as any).require;
 if(typeof load!=='function')return unknown;
 try{
  const {host}=load('uxp') as HostRuntime;
  const version=host?.version;
  if(typeof version==='string'&&/^\d+(\.\d+){1,4}$/.test(version))unknown.hostVersion=version;
 }catch{/* no usable host version */}
 let app:HostRuntime;
 try{app=load('premierepro') as HostRuntime;if(!app?.Project)return {...unknown,runtime:'missing'};}
 catch{return {...unknown,runtime:'missing'};}
 unknown.runtime=presence(app.Project.getActiveProject);
 unknown.effectFactory=presence(app.VideoFilterFactory?.createComponent);
 unknown.compositedFrame=presence(app.Exporter?.exportSequenceFrame);
 unknown.nativeKeyframeTime=presence(app.TickTime?.createWithSeconds);
 if(unknown.runtime!=='present')return unknown;
 try{
  const project=await app.Project.getActiveProject();
  if(!project){unknown.activeProject='missing';return unknown;}
  unknown.activeProject='present';
  unknown.lockedTransactions=presence(project.lockedAccess,project.executeTransaction);
  const sequence=await project.getActiveSequence?.();
  if(sequence)unknown.sequenceSelection=presence(sequence.getSelection);
 }catch{/* inspection itself failed; do not infer compatibility */}
 return unknown;
}
