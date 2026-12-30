import {assertClipEnabled,assertOnline,EditBlocked} from './editability.ts';
import {videoSelection} from './videoSelection.ts';
// Premiere Pro 26.3 UXP adapter. Runtime calls follow @adobe/premierepro.

import type { premierepro } from '@adobe/premierepro';
import type { HostBridge, ClipRef } from './premiereAdapter.ts';
import type { CompatibleContract, ParameterValue } from '../domain/presetSchema.ts';
import { toNative, toCanonical } from './valueConversion.ts';
import { BINDINGS, getBinding } from '../../../../../shared/generated/parameterBindings.ts';

const MATCH_NAME = 'AE.io.github.anmol2k5.statemotion.effect';
type Runtime = Pick<premierepro, 'Project' | 'VideoFilterFactory' | 'PointF' | 'Color'> & Partial<Pick<premierepro,'ClipProjectItem'|'Constants'|'TrackItemSelection'|'EventManager'>>;

type Project = NonNullable<Awaited<ReturnType<Runtime['Project']['getActiveProject']>>>;
type ActionFactory=()=>unknown;
function sameProject(a:Project,b:Project){
 if(a===b)return true;
 const key=(p:Project)=>p.guid===undefined?'':String(p.guid);
 const id=key(a);return id!==''&&id!=='[object Object]'&&id===key(b);
}

function loadRuntime(): Runtime {
  const runtime = (globalThis as any).require?.('premierepro');
  if (!runtime) throw new Error('Premiere Pro UXP API unavailable');
  return runtime;
}

export class UxpHostBridge implements HostBridge {
  private readonly items = new Map<string, any>();
  private ids = new WeakMap<object, string>();
  private timeline = '';
  private pendingTimeline = '';
  private syncTimeline(project:Project|null|undefined, sequence:{guid:unknown}|null|undefined){
    const timeline=project&&sequence?JSON.stringify([String(project.guid),String(sequence.guid)]):'';
    if(timeline!==this.timeline){
      this.timeline=timeline;
      this.items.clear();
      this.ids=new WeakMap();
    }
  }
  private readonly effectIds=new WeakMap<object,string>();
  private nextEffectId=1;
  private nextId = 1;
  private pendingActions: ActionFactory[] | null = null;
  private pendingProject:Project|null=null;
  private pendingLabel = '';
  private readonly pendingEffects = new Map<string, any>();

  constructor(private readonly ppro: Runtime = loadRuntime()) {}

  watchChanges(listener:()=>void):()=>void {
    const {EventManager,Constants}=this.ppro;
    if(!EventManager?.addGlobalEventListener||!EventManager.removeGlobalEventListener||!Constants)return ()=>{};
    const sequence=Constants.SequenceEvent,project=Constants.ProjectEvent;
    const desired=[sequence?.SELECTION_CHANGED,sequence?.ACTIVATED,sequence?.CLOSED,project?.ACTIVATED,project?.CLOSED,project?.DIRTY];
    const bound:Parameters<typeof EventManager.addGlobalEventListener>[0][]=[];
    let active=true;
    const handler=()=>{if(active)listener();};
    for(const event of new Set(desired)){
      if(event===undefined||event===null)continue;
      try{EventManager.addGlobalEventListener(event,handler);bound.push(event);}catch{/* host version fallback: explicit Refresh stays available */}
    }
    return ()=>{active=false;for(const event of bound)try{EventManager.removeGlobalEventListener(event,handler);}catch{/* inactive handler remains inert */}};
  }

  async clipName(clip:ClipRef):Promise<string|undefined>{
    const name=await this.resolveClip(clip)?.getName?.();
    return typeof name==='string'?name:undefined;
  }

  async frameSize(){
    const sequence=await (await this.ppro.Project.getActiveProject())?.getActiveSequence();
    const size=await sequence?.getFrameSize?.();
    return size?{width:size.width,height:size.height}:undefined;
  }

  async getSelection(): Promise<ClipRef[]> {
    const project = await this.ppro.Project.getActiveProject();
    const sequence = await project?.getActiveSequence();
    this.syncTimeline(project,sequence);
    const selection = await sequence?.getSelection();
    const selected = sequence && selection ? await videoSelection(sequence, await selection.getTrackItems()) : [];
    const clips: ClipRef[] = [];
    for (const item of selected) {
      try {
        const chain = await item.getComponentChain();
        if (typeof chain?.createAppendComponentAction !== 'function') continue;
        const clipId = this.remember(item);
        clips.push({ clipId });
      } catch { /* audio or unsupported item */ }
    }
    return clips;
  }

  async assertEditable(clip:ClipRef){
    const item=this.resolveClip(clip);
    if(!item)throw new EditBlocked('Selection changed. Select the clip again.');
    await assertClipEnabled(item);
    if(!this.ppro.ClipProjectItem?.cast||typeof item.getProjectItem!=='function')return;
    // An adjustment layer or nested sequence has no single backing media file.
    if(await item.isAdjustmentLayer?.())return;
    try{
      const media=this.ppro.ClipProjectItem.cast(await item.getProjectItem());
      if(!media||await media.isSequence?.())return;
      await assertOnline(media);
    }catch(error){
      if(error instanceof EditBlocked)throw error;
      throw new EditBlocked('Cannot check the clip source. Refresh the selection.');
    }
  }

  async sequenceClips():Promise<ClipRef[]> {
    const project=await this.ppro.Project.getActiveProject();
    const sequence=await project?.getActiveSequence();
    this.syncTimeline(project,sequence);
    if(!sequence||!this.ppro.Constants)throw Error('Sequence access unavailable');
    const clips:ClipRef[]=[];
    const count=await sequence.getVideoTrackCount();
    for(let i=0;i<count;i++){
      const track=await sequence.getVideoTrack(i);
      for(const item of await track.getTrackItems(this.ppro.Constants.TrackItemType.CLIP,false)){
        clips.push({clipId:this.remember(item)});
      }
    }
    return clips;
  }

  async selectClips(clips:ClipRef[]){
    const sequence=await (await this.ppro.Project.getActiveProject())?.getActiveSequence();
    const factory=this.ppro.TrackItemSelection;
    if(!sequence||!factory||!clips.length)throw Error('Cannot select matches');
    const active=new Set((await this.sequenceClips()).map(c=>c.clipId));
    if(clips.some(c=>!active.has(c.clipId)))throw Error('Sequence changed');
    let selected=false;
    factory.createEmptySelection(selection=>{
      for(const clip of clips)if(!selection.addItem(this.resolveClip(clip)))return;
      selected=sequence.setSelection(selection);
    });
    if(!selected)throw Error('Selection failed');
  }

  async hasStateMotionEffect(clip: ClipRef): Promise<boolean> {
    if(this.pendingEffects.has(clip.clipId)&&!clip.effectId)return true;
    const entries=await this.effectsOn(clip);
    return clip.effectId?entries.some(e=>this.effectId(e)===clip.effectId):entries.length>0;
  }

  async getContract(clip: ClipRef): Promise<CompatibleContract | null> {
    const effect = await this.findEffect(clip);
    if (!effect || effect.getParamCount() < 3) return null;
    try {
      const schemaVersion = await this.readParamNumber(effect, this.paramIndex(effect,'SM Schema Version'));
      const parameterCount = await this.readParamNumber(effect, this.paramIndex(effect,'SM Param Count'));
      const bindingRevision = await this.readParamNumber(effect, this.paramIndex(effect,'SM Binding Rev'));
      return { schemaVersion, parameterCount, bindingRevision };
    } catch {
      return null;
    }
  }

  async enumerateParamIndex(clip: ClipRef, wireName: string): Promise<number | undefined> {
    const effect = await this.findEffect(clip);
    if (!effect || effect.getParamCount() < BINDINGS.length) return undefined;
    return this.paramIndex(effect,wireName);
  }

  async readLogical(clip: ClipRef, logicalId: string): Promise<ParameterValue | undefined> {
    const binding = getBinding(logicalId);
    if (!binding) return undefined;
    const effect = await this.findEffect(clip);
    const index = effect ? this.paramIndex(effect,binding.wireName) : undefined;
    if (!effect || index === undefined) throw new Error('Cannot resolve parameter');
    const keyframe = await effect.getParam(index).getStartValue();
    const raw = keyframe?.value?.value;
    if (raw === undefined) return undefined;
    if(binding.nativeType==='COLOR'){
      if(!raw||!['red','green','blue'].every(channel=>typeof raw[channel]==='number'&&Number.isFinite(raw[channel])))throw new Error('Invalid host color');
      const hex=['red','green','blue'].map(channel=>Math.round(Math.min(1,Math.max(0,raw[channel]))*255).toString(16).padStart(2,'0')).join('');
      return '#'+hex;
    }
    return toCanonical(logicalId, this.unmarshalNative(raw), binding);
  }

  async writeLogical(clip: ClipRef, logicalId: string, value: ParameterValue): Promise<void> {
    const binding = getBinding(logicalId);
    if (!binding) throw new Error(`Unknown logical ID ${logicalId}`);
    const effect = await this.findEffect(clip);
    const index = effect ? this.paramIndex(effect,binding.wireName) : undefined;
    if (!effect || index === undefined) throw new Error(`Cannot resolve parameter ${logicalId}`);
    const chain=await this.resolveClip(clip)?.getComponentChain();
    if(!chain)throw new Error('Effect chain unavailable');
    const fence=this.chainFence(chain);
    let native = this.marshalNative(toNative(logicalId, value, binding));
    if(binding.nativeType==='COLOR'){
      if(typeof value!=='string'||!/^#[a-f0-9]{6}$/i.test(value)||!this.ppro.Color)throw new Error('Unsupported color');
      native=new (this.ppro.Color as any)(parseInt(value.slice(1,3),16)/255,parseInt(value.slice(3,5),16)/255,parseInt(value.slice(5,7),16)/255,1);
    }
    await this.addAction(()=>{
      fence();
      const current=this.paramIndex(effect,binding.wireName);
      if(current===undefined)throw new Error('Required parameter changed');
      const param=effect.getParam(current);
      return param.createSetValueAction(param.createKeyframe(native));
    }, 'StateMotion: edit parameter');
  }

  async beginUndo(label: string): Promise<void> {
    if (this.pendingActions) throw new Error('Nested Premiere transaction');
    const project=await this.ppro.Project.getActiveProject();
    if(!project||typeof project.lockedAccess!=='function')throw new Error('Premiere project lock unavailable');
    this.pendingActions = [];
    this.pendingProject=project;
    this.pendingTimeline=this.timeline;
    this.pendingLabel = label;
  }

  async endUndo(): Promise<void> {
    const actions = this.pendingActions ?? [];
    const label = this.pendingLabel;
    const expected=this.pendingProject,expectedTimeline=this.pendingTimeline;
    this.pendingActions = null;
    this.pendingProject=null;
    this.pendingLabel = '';
    this.pendingEffects.clear();
    if (!actions.length) return;
    const project = await this.ppro.Project.getActiveProject();
    if(!project||!expected||!sameProject(expected,project))throw new Error('Active project changed');
    const sequence=await project.getActiveSequence();
    this.syncTimeline(project,sequence);
    if(!sequence||expectedTimeline!==this.timeline)throw new EditBlocked('Active sequence changed. Select the clip again.');
    this.commitLocked(project,actions,label);
  }

  private commitLocked(project:Project,factories:ActionFactory[],label:string){
    if(typeof project.lockedAccess!=='function')throw new Error('Premiere project lock unavailable');
    let entered=false,ok=false;
    // Premiere 26.3 explicitly requires *creation and use* of Actions under
    // the same synchronous project lock. No async awaits inside this callback.
    project.lockedAccess(()=>{
      if(entered)throw new Error('Premiere repeated a project lock callback');
      entered=true;
      const actions=factories.map(create=>create());
      if(actions.some(action=>!action))throw new Error('Premiere failed to create an action');
      ok=project.executeTransaction(compound=>{
        for(const action of actions)if(!compound.addAction(action as never))throw new EditBlocked('Premiere rejected the edit. Check track locks and inspect Effect Controls before retrying.');
      },label);
    });
    if(!entered||!ok)throw new EditBlocked('Premiere refused the transaction. Check track locks and inspect Effect Controls before retrying.');
  }

  async applyEffect(clip: ClipRef): Promise<void> {
    const item = this.resolveClip(clip);
    if (!item) throw new Error('Selected clip is no longer available');
    const chain = await item.getComponentChain();
    const fence=this.chainFence(chain);
    const effect = await this.ppro.VideoFilterFactory.createComponent(MATCH_NAME);
    if(!effect)throw new Error('Premiere could not create the native effect');
    if(this.pendingActions)this.pendingEffects.set(clip.clipId, effect);
    await this.addAction(()=>{fence();return chain.createAppendComponentAction(effect);}, 'StateMotion: add effect');
  }

  async removeEffect(clip: ClipRef): Promise<void> {
    const effect = await this.findEffect(clip);
    if (!effect) return;
    const item = this.resolveClip(clip);
    if (!item) throw new Error('Selected clip is no longer available');
    const chain = await item.getComponentChain();
    const fence=this.chainFence(chain);
    await this.addAction(()=>{fence();return chain.createRemoveComponentAction(effect);}, 'StateMotion: remove effect');
    this.pendingEffects.delete(clip.clipId);
  }

  private async addAction(factory: ActionFactory, label: string): Promise<void> {
    if (this.pendingActions) {
      this.pendingActions.push(factory);
      return;
    }
    const project = await this.ppro.Project.getActiveProject();
    if(!project)throw new Error('Active project unavailable');
    this.commitLocked(project,[factory],label);
  }

  private remember(item: object): string {
    let id = this.ids.get(item);
    if (!id) { id = `selection-${this.nextId++}`; this.ids.set(item, id); }
    this.items.set(id, item);
    return id;
  }

  private resolveClip(clip: ClipRef): any {
    return this.items.get(clip.clipId) ?? null;
  }

  private chainFence(chain:any):()=>void {
    const count=chain.getComponentCount();
    const components=Array.from({length:count},(_,index)=>chain.getComponentAtIndex(index));
    return ()=>{
      if(chain.getComponentCount()!==count||components.some((component,index)=>chain.getComponentAtIndex(index)!==component))
        throw new Error('Effect chain changed before commit');
    };
  }
  private effectId(effect:object):string{
    let id=this.effectIds.get(effect);
    if(!id){id='instance-'+this.nextEffectId++;this.effectIds.set(effect,id);}
    return id;
  }
  private async effectsOn(clip:ClipRef):Promise<any[]>{
    const item=this.resolveClip(clip);
    if(!item)return [];
    const chain=await item.getComponentChain(),matched:any[]=[];
    for(let i=0;i<chain.getComponentCount();i++){
      const component=chain.getComponentAtIndex(i);
      if(await component.getMatchName()===MATCH_NAME)matched.push(component);
    }
    return matched;
  }
  async effectInstances(clip:ClipRef):Promise<ClipRef[]>{
    return (await this.effectsOn(clip)).map(effect=>({clipId:clip.clipId,effectId:this.effectId(effect)}));
  }
  private async findEffect(clip: ClipRef): Promise<any> {
    const pending = this.pendingEffects.get(clip.clipId);
    if (pending&&!clip.effectId) return pending;
    const matched=await this.effectsOn(clip);
    if(clip.effectId)return matched.find(effect=>this.effectId(effect)===clip.effectId)??null;
    // Without an explicit instance choice, refuse ambiguity rather than write
    // the first of multiple instances. Insertion uses hasStateMotionEffect.
    return matched.length===1?matched[0]:null;
  }

  private paramIndex(effect:any, wireName:string):number|undefined {
    const matches:number[]=[];
    for(let i=0;i<effect.getParamCount();i++)if(effect.getParam(i).displayName===wireName)matches.push(i);
    return matches.length===1?matches[0]:undefined;
  }
  async cancelUndo():Promise<void>{this.pendingActions=null;this.pendingProject=null;this.pendingLabel='';this.pendingEffects.clear();}
  private async readParamNumber(effect: any, index: number|undefined): Promise<number> {
    if(index===undefined)throw new Error('Cannot resolve contract metadata');
    const keyframe = await effect.getParam(index).getStartValue();
    const value = Number(keyframe?.value?.value);
    if (!Number.isFinite(value)) throw new Error('Invalid contract metadata');
    return value;
  }

  private marshalNative(value: any): any {
    if (value && typeof value === 'object' && 'x' in value && 'y' in value) {
      return new (this.ppro.PointF as any)(value.x, value.y);
    }
    return value;
  }

  private unmarshalNative(value: any): any {
    if (value && typeof value === 'object' && 'x' in value && 'y' in value) {
      return { x: value.x, y: value.y };
    }
    return value;
  }
}
