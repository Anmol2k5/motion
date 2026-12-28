// Supported Premiere 26.3 sequence playhead APIs. User-triggered seek only;
// preview playback remains illustrative and never plays the real Program Monitor.
import type {premierepro} from '@adobe/premierepro';
import {sequenceIdentity} from './sequenceIdentity.ts';
type Runtime=Pick<premierepro,'Project'|'TickTime'>;
type Sequence=NonNullable<Awaited<ReturnType<NonNullable<Awaited<ReturnType<Runtime['Project']['getActiveProject']>>>['getActiveSequence']>>>;
export interface SequenceRange {sequenceId:string;endSeconds:number;positionSeconds:number;frameSeconds:number;}
export interface SequenceNavigation {
 read():Promise<SequenceRange>;
 seek(range:SequenceRange,fraction:number,stillCurrent:()=>boolean):Promise<SequenceRange>;
}
function validRange(s:SequenceRange):boolean{
 return !!s.sequenceId&&Number.isFinite(s.endSeconds)&&s.endSeconds>0&&Number.isFinite(s.positionSeconds)&&s.positionSeconds>=0&&s.positionSeconds<=s.endSeconds+s.frameSeconds&&Number.isFinite(s.frameSeconds)&&s.frameSeconds>0&&s.frameSeconds<=1;
}
export function createSequenceNavigation(runtime?:Runtime):SequenceNavigation|undefined {
 const host=runtime??(globalThis as {require?:(name:string)=>unknown}).require?.('premierepro') as Runtime|undefined;
 if(!host?.Project?.getActiveProject||!host.TickTime?.createWithSeconds||!host.TickTime?.createWithTicks)return undefined;
 const active=async()=>{
  const project=await host.Project.getActiveProject();
  const seq=await project?.getActiveSequence();
  if(!project||!seq||typeof seq.setPlayerPosition!=='function'||typeof seq.getEndTime!=='function'||typeof seq.getTimebase!=='function')throw Error('Timeline seek unavailable');
  return {sequence:seq,id:sequenceIdentity(project,seq)};
 };
 const range=async({sequence,id}:{sequence:Sequence;id:string}):Promise<SequenceRange>=>{
  const seq={sequenceId:id,endSeconds:(await sequence.getEndTime()).seconds,
   positionSeconds:(await sequence.getPlayerPosition()).seconds,frameSeconds:host.TickTime.createWithTicks(await sequence.getTimebase()).seconds};
  if(!validRange(seq))throw Error('Timeline range unavailable');
  if((await active()).id!==id)throw Error('Project or sequence changed');
  return seq;
 };
 return {
  async read(){return range(await active());},
  async seek(expected,fraction,stillCurrent){
   if(!stillCurrent()||!validRange(expected)||!Number.isFinite(fraction)||fraction<0||fraction>1)throw Error('Timeline seek cancelled');
   const selected=await active(),fresh=await range(selected);
   if(fresh.sequenceId!==expected.sequenceId||fresh.endSeconds!==expected.endSeconds||fresh.frameSeconds!==expected.frameSeconds)throw Error('Sequence or range changed');
   const requested=host.TickTime.createWithSeconds(fresh.endSeconds*fraction);
   if(!stillCurrent()||(await active()).id!==fresh.sequenceId||!stillCurrent())throw Error('Timeline seek cancelled');
   if(!await selected.sequence.setPlayerPosition(requested))throw Error('Premiere did not accept seek');
   if(!stillCurrent())throw Error('Timeline seek cancelled');
   const after=await range(await active());
   if(after.sequenceId!==fresh.sequenceId||Math.abs(after.positionSeconds-requested.seconds)>fresh.frameSeconds+1e-6)throw Error('Playhead position not verified');
   return after;
  },
 };
}
