import {EditBlocked} from './editability.ts';
import {sameSettings} from '../domain/transfer.ts';
import type {ParameterValues} from '../domain/presetSchema.ts';
import { validatePreset } from '../domain/presetSchema.ts';
import { validateParameterValues,canonicalDefault } from '../domain/parameterValues.ts';
// StateMotion Preset Panel — PremiereAdapter (thin host seam).
//
// The adapter is the ONLY module that talks to Premiere. It depends on a
// HostBridge (the real UXP implementation at runtime, or a fake in tests).
// Runtime indexes never leave EffectParameterMap. Unknown/newer contracts are
// read-only diagnostics and are never written to.

import { buildApplyPlan, type SelectionItem, ItemStatus } from '../domain/applyPlan.ts';
import { checkCompatibility, CompatLevel } from '../domain/compatibility.ts';
import { getBinding, LOGICAL_IDS } from '../../../../../shared/generated/parameterBindings.ts';
import type { StateMotionPreset, CanonicalStateMotionConfig, ParameterValue } from '../domain/presetSchema.ts';

export interface ClipRef {
  clipId: string;
  /** Ephemeral identity of an explicitly chosen effect instance. Never saved to a preset. */
  effectId?:string;
}
export interface InstanceChoice {clip:ClipRef;targets:ClipRef[];}

export interface FrameSize {width:number;height:number}
export interface HostBridge {
  clipName?(clip:ClipRef):Promise<string|undefined>;
  frameSize?():Promise<FrameSize|undefined>;
  sequenceClips?():Promise<ClipRef[]>;
  watchChanges?(listener:()=>void):()=>void;
  effectInstances?(clip:ClipRef):Promise<ClipRef[]>;
  selectClips?(clips:ClipRef[]):Promise<void>;
  getSelection(): Promise<ClipRef[]>;
  assertEditable?(clip:ClipRef):Promise<void>;
  hasStateMotionEffect(clip: ClipRef): Promise<boolean>;
  getContract(clip: ClipRef): Promise<{ schemaVersion: number; bindingRevision: number; parameterCount: number } | null>;
  enumerateParamIndex(clip: ClipRef, wireName: string): Promise<number | undefined>;
  readLogical(clip: ClipRef, logicalId: string): Promise<ParameterValue | undefined>;
  writeLogical(clip: ClipRef, logicalId: string, value: ParameterValue): Promise<void>;
  beginUndo(label: string): Promise<void>;
  endUndo(): Promise<void>;
  cancelUndo(): Promise<void>;
  applyEffect(clip: ClipRef): Promise<void>;
  removeEffect(clip: ClipRef): Promise<void>;
}

export interface DetectResult {
  supported: ClipRef[];
  unsupported: ClipRef[];
  multipleInstances?:InstanceChoice[];
}

export interface ApplyReport {
  warning?:string;
  applied: string[];
  skipped: string[];
  failed: string[];
  reasons: Record<string, string>;
}

export class PremiereAdapter {
  private pending:Promise<unknown>=Promise.resolve();
  constructor(private host: HostBridge) {}
  async clipName(clip:ClipRef){
    try{return (await this.host.clipName?.(clip))?.trim();}catch{return undefined;}
  }
  async frameSize():Promise<FrameSize|undefined>{
    try{
      const size=await this.host.frameSize?.();
      if(size&&[size.width,size.height].every(n=>Number.isFinite(n)&&n>0))return size;
    }catch{/* Older hosts can still edit normalized percentages. */}
  }
  private exclusive<T>(run:()=>Promise<T>):Promise<T>{
    const result=this.pending.then(run,run);this.pending=result.then(()=>{},()=>{});return result;
  }
  private async transaction(label:string,clip:ClipRef,run:()=>Promise<void>):Promise<void>{
    await this.host.assertEditable?.(clip);
    await this.host.beginUndo(label);
    try {
      await run();
      await this.host.assertEditable?.(clip);
      await this.assertSelected(clip);
      await this.host.endUndo();
    }
    catch(error){await this.host.cancelUndo();throw error;}
  }
  private async assertSelected(clip:ClipRef):Promise<void>{
    if(!(await this.host.getSelection()).some(c=>c.clipId===clip.clipId))throw new EditBlocked('Selection changed. Select the clip again.');
  }
  private async assertCompatible(clip:ClipRef):Promise<void>{
    const compat=checkCompatibility(await this.host.getContract(clip));
    if(compat.level===CompatLevel.ReadOnly)throw new ContractReadOnly(compat.reasons);
    if(compat.level!==CompatLevel.Ok)throw new ContractIncompatible(compat.reasons);
  }
  watchChanges(listener:()=>void):()=>void {return this.host.watchChanges?.(listener)??(()=>{});}
  async detectSelection(choices:ReadonlyMap<string,string>=new Map()):Promise<DetectResult>{
    const supported:ClipRef[]=[],unsupported:ClipRef[]=[],multipleInstances:InstanceChoice[]=[];
    const selected=await this.host.getSelection();
    for(const clip of selected){
      const instances=await this.host.effectInstances?.(clip);
      let target=clip;
      if(instances&&instances.length>1){
        multipleInstances.push({clip,targets:instances});
        // Exact instance selection is only for one selected clip. Batch edits
        // must never silently operate on the first of several native effects.
        const choice=selected.length===1?instances.find(x=>x.effectId===choices.get(clip.clipId)):undefined;
        if(!choice){unsupported.push(clip);continue;}
        target=choice;
      }
      const has=instances?instances.length>0:await this.host.hasStateMotionEffect(target);
      const compat=checkCompatibility(await this.host.getContract(target));
      (has&&compat.level===CompatLevel.Ok?supported:unsupported).push(target);
    }
    return {supported,unsupported,...(multipleInstances.length?{multipleInstances}:{})};
  }
  async addMissing(clips:ClipRef[]):Promise<ApplyReport>{
    return this.exclusive(async()=>{
      const report:ApplyReport={applied:[],failed:[],skipped:[],reasons:{}};
      for(const clip of clips){
        try{
          await this.assertSelected(clip);
          if(await this.host.hasStateMotionEffect(clip)){
            report.skipped.push(clip.clipId);continue;
          }
          await this.transaction('StateMotion: add effect',clip,async()=>{
            await this.host.applyEffect(clip);
            await this.assertCompatible(clip);
          });
          report.applied.push(clip.clipId);
        }catch(error){
          report.failed.push(clip.clipId);report.reasons[clip.clipId]=error instanceof EditBlocked?error.message:'Could not add a compatible effect';
        }
      }
      return report;
    });
  }
  async applyPresetToSelection(preset:StateMotionPreset,selectionClipIds?:string[],instanceTargets?:ReadonlyMap<string,string>):Promise<ApplyReport>{
    return this.exclusive(async()=>{
      const selected=await this.host.getSelection();
      const clips=selectionClipIds?selectionClipIds.map(clipId=>({clipId,...(instanceTargets?.has(clipId)?{effectId:instanceTargets.get(clipId)}:{})})):selected;
      const report:ApplyReport={applied:[],skipped:[],failed:[],reasons:{}};
      const validation=validatePreset(preset);
      const values:Record<string,ParameterValue>={};
      if(validation.ok){for(const id of LOGICAL_IDS)if(isCreative(id))values[id]=canonicalDefault(id)!;Object.assign(values,preset.parameters);}
      for(const clip of clips){
        try {
          if(!validation.ok)throw new Error('Invalid or incompatible preset');
          if(!selected.some(c=>c.clipId===clip.clipId))throw new Error('Selection changed');
          await this.transaction('StateMotion: apply '+preset.name,clip,async()=>{
            if(clip.effectId&&selected.length!==1)throw new Error('Select a single effect instance');
            if(!(await this.host.hasStateMotionEffect(clip))){
              if(clip.effectId)throw new Error('Effect instance changed');
              try{await this.host.applyEffect(clip);}catch{throw new EffectUnavailable();}
            }
            await this.assertCompatible(clip);
            for(const [id,value] of Object.entries(values)){
              const binding=getBinding(id)!;
              if(await this.host.enumerateParamIndex(clip,binding.wireName)===undefined)throw new Error('Cannot resolve required parameter');
            }
            for(const [id,value] of Object.entries(values))await this.host.writeLogical(clip,id,value);
          });
          report.applied.push(clip.clipId);
        }catch(error){report.failed.push(clip.clipId);report.reasons[clip.clipId]=error instanceof EditBlocked?error.message:error instanceof EffectUnavailable?'Cannot add StateMotion. Check the native effect in Premiere Effects or switch to Native keyframes.':error instanceof ContractIncompatible||error instanceof ContractReadOnly?'Contract incompatible':error instanceof Error&&error.message==='Selection changed'?'Selection changed':'Operation failed; no staged changes were committed';}
      }
      return report;
    });
  }
  async getContract(clip:ClipRef){return this.host.getContract(clip);}
  async findMatches(source:ClipRef,baseline:ParameterValues){
    await this.assertSelected(source);
    if(source.effectId)throw Error('Batch matching requires one unambiguous StateMotion instance per clip');
    if(!this.host.sequenceClips)throw Error('Sequence access unavailable');
    const matches:ClipRef[]=[];
    for(const clip of await this.host.sequenceClips()){
      if(clip.clipId===source.clipId)continue;
      if(!await this.host.hasStateMotionEffect(clip))continue;
      if(checkCompatibility(await this.host.getContract(clip)).level!==CompatLevel.Ok)continue;
      if(sameSettings((await this.readState(clip)).parameters,baseline))matches.push(clip);
    }
    return matches;
  }
  async selectMatches(source:ClipRef,clips:ClipRef[],baseline:ParameterValues){
    if(!this.host.selectClips)throw Error('Timeline selection unavailable');
    await this.assertSelected(source);
    for(const clip of clips){
      if(!sameSettings((await this.readState(clip)).parameters,baseline))throw Error('Match changed');
    }
    await this.host.selectClips([source,...clips]);
  }
  async paste(clips:ClipRef[],values:ParameterValues,expected?:ParameterValues):Promise<ApplyReport>{
    if(!Object.keys(values).length)throw Error('Empty paste');
    const report:ApplyReport={applied:[],skipped:[],failed:[],reasons:{}};
    for(const clip of clips){
      try{
        await this.writeParameters(clip,values,expected);
        report.applied.push(clip.clipId);
      }catch(error){
        report.failed.push(clip.clipId);
        report.reasons[clip.clipId]=error instanceof EditBlocked?error.message:'Selection, settings or compatibility changed, or write failed';
      }
    }
    return report;
  }
  async writeParameters(clip:ClipRef,values:Record<string,ParameterValue>,expected?:ParameterValues):Promise<void>{
    return this.exclusive(async()=>{
      const result=validateParameterValues(values);
      if(!result.ok)throw new Error('Invalid parameter values');
      await this.assertCompatible(clip);await this.assertSelected(clip);
      for(const id of Object.keys(values))if(await this.host.enumerateParamIndex(clip,getBinding(id)!.wireName)===undefined)throw new Error('Cannot resolve required parameter');
      if(expected&&!sameSettings((await this.readState(clip)).parameters,expected))throw Error('Match changed');
      await this.transaction('StateMotion: edit parameters',clip,async()=>{
        for(const [id,value] of Object.entries(values))await this.host.writeLogical(clip,id,value);
      });
    });
  }
  async writeLogical(clip:ClipRef,id:string,value:ParameterValue):Promise<void>{return this.writeParameters(clip,{[id]:value});}
  async readState(clip:ClipRef):Promise<CanonicalStateMotionConfig>{
    await this.assertCompatible(clip);
    if(!(await this.host.hasStateMotionEffect(clip)))throw new Error('No StateMotion effect on clip');
    const parameters:Record<string,ParameterValue>={};
    for(const id of LOGICAL_IDS){if(!isCreative(id))continue;const value=await this.host.readLogical(clip,id);if(value!==undefined)parameters[id]=value;}
    return {parameters};
  }
  async removeEffect(clip:ClipRef):Promise<void>{
    return this.exclusive(async()=>{await this.assertSelected(clip);await this.assertCompatible(clip);await this.transaction('StateMotion: remove effect',clip,()=>this.host.removeEffect(clip));});
  }
  async swapStates(clip:ClipRef):Promise<void>{
    return this.updateStates(clip,'swap');
  }
  private async updateStates(clip:ClipRef,action:'swap'|'copy-a-b'|'copy-b-a'):Promise<void>{
    return this.exclusive(async()=>{
      await this.assertSelected(clip);const state=await this.readState(clip);
      const values:Record<string,ParameterValue>={};
      for(const id of Object.keys(state.parameters)){
        if(action==='copy-a-b'&&!id.endsWith('.b'))continue;
        if(action==='copy-b-a'&&!id.endsWith('.a'))continue;
        const target=id.endsWith('.a')?id.slice(0,-2)+'.b':id.endsWith('.b')?id.slice(0,-2)+'.a':id;
        if(target!==id&&state.parameters[target]!==undefined)values[id]=state.parameters[target];
      }
      if(!Object.keys(values).length)throw new Error('No paired state parameters available');
      const label=action==='swap'?'swap states':action==='copy-a-b'?'copy A to B':'copy B to A';
      await this.transaction('StateMotion: '+label,clip,async()=>{for(const [id,value] of Object.entries(values))await this.host.writeLogical(clip,id,value);});
    });
  }
  async runSelectionAction(action:'swap'|'copy-a-b'|'copy-b-a'|'remove'|'reset',clips:ClipRef[]):Promise<ApplyReport>{
    const report:ApplyReport={applied:[],skipped:[],failed:[],reasons:{}};
    for(const clip of clips){try{if(action==='remove')await this.removeEffect(clip);else if(action==='reset'){
      const defaults:ParameterValues={};
      for(const id of LOGICAL_IDS)if(isCreative(id))defaults[id]=canonicalDefault(id)!;
      await this.writeParameters(clip,defaults);
    }else await this.updateStates(clip,action);report.applied.push(clip.clipId);}catch(error){report.failed.push(clip.clipId);report.reasons[clip.clipId]=error instanceof EditBlocked?error.message:'Operation failed; retry this clip';}}
    return report;
  }
}

class EffectUnavailable extends Error {}
export class ContractIncompatible extends Error {
  constructor(public reasons: string[]) { super('Contract incompatible: ' + reasons.join('; ')); }
}

export class ContractReadOnly extends Error {
  constructor(public reasons: string[]) { super('Contract read-only: ' + reasons.join('; ')); }
}

// Pure filter: creative params only (exclude hidden metadata ownership).
function isCreative(logicalId: string): boolean {
  const b = getBinding(logicalId);
  return !!b && b.stateOwnership !== 'metadata';
}
