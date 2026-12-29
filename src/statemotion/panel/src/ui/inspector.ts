import {livePreview} from './livePreview.ts';
import {createProgressSample} from '../preview/previewCard.ts';
import {statePreview} from './statePreview.ts';
import {groups,routes,transfer,sameSettings} from '../domain/transfer.ts';
import type {ClipRef} from '../host/premiereAdapter.ts';
import type {ParameterValues} from '../domain/presetSchema.ts';
// Inspector edits canonical values; native units and transactions stay in the host seam.
import { el, clear, showState, accordion } from './components.ts';
import { OperationStatus } from './operationStatus.ts';
import { CurveEditor } from './curveEditor.ts';
import { BINDINGS, type ParameterBinding } from '../../../../../shared/generated/parameterBindings.ts';
import { canonicalDefault } from '../domain/parameterValues.ts';
import { buildUserPresetFromConfig, type ParameterValue, type StateMotionPreset, type CanonicalStateMotionConfig } from '../domain/presetSchema.ts';
import type { PremiereAdapter, ApplyReport } from '../host/premiereAdapter.ts';
import type { PresetRepository } from '../domain/presetStorage.ts';
export interface InspectorOptions {
  onBrowsePresets?:()=>void|Promise<void>;
  promptName?:(initial:string)=>Promise<string|null>;
  confirmRemoval?:()=>Promise<boolean>;
  confirmReset?:()=>Promise<boolean>;
  onOperation?:(report:ApplyReport)=>void;
}
const ENUMS:Record<string,string[]>={ProgressMode:['A to B','B to A','A to B to A','B to A to B','Hold A','Hold B','Manual'],AlignmentMode:['Clip Start','Clip End','Entire Clip'],EasingMode:['Linear','Ease In','Ease Out','Ease In/Out','Custom Bezier','Spring','Bounce']};
const displayNumber=(value:number)=>String(Number(value.toFixed(6)));
export class InspectorView {
  private lastPreset:StateMotionPreset|null=null;
  private repository:PresetRepository|null=null;
  private generation=0;
  private stopPreview?:()=>void;
  private stopWatch?:()=>void;
  dispose(){++this.generation;this.stopWatch?.();this.stopWatch=undefined;this.stopPreview?.();this.stopPreview=undefined;}
  private watch(container:HTMLElement,generation:number,status?:OperationStatus,onChange?:()=>void,stillCurrent?:()=>Promise<boolean>) {
    let timer:ReturnType<typeof setTimeout>|undefined;
    let active=true,revision=0;
    const current=()=>active&&generation===this.generation&&container.isConnected!==false;
    const refresh=async()=>{
      if(!current())return;
      if(status?.isBusy()){timer=setTimeout(refresh,150);return;}
      const request=revision;
      try{if(await stillCurrent?.())return;}catch{/* reload visibly rather than use a stale inspector */}
      if(current()&&request===revision){
        if(status?.isBusy()){timer=setTimeout(refresh,150);return;}
        await this.render(container);
      }
    };
    const unsubscribe=this.adapter.watchChanges?.(()=>{
      if(!active||generation!==this.generation)return;
      revision++;onChange?.();clearTimeout(timer);timer=setTimeout(refresh,150);
    });
    this.stopWatch=()=>{active=false;clearTimeout(timer);unsubscribe?.();};
  }
  private clipboard?:ParameterValues;
  private instanceChoices=new Map<string,string>();
  private include=new Set<string>(groups);
  private notice='';
  private expandedSections=new Map<string,boolean>();
  private section(title:string,content:HTMLElement[],defaultOpen=false):HTMLElement{
    return accordion(title,content,this.expandedSections.get(title)??defaultOpen,open=>this.expandedSections.set(title,open));
  }
  constructor(private adapter:PremiereAdapter,private options:InspectorOptions={}){}
  setLastPreset(p:StateMotionPreset|null){this.lastPreset=p;}
  setRepository(repo:PresetRepository){this.repository=repo;}
  async render(container:HTMLElement):Promise<void>{
    this.dispose();
    const generation=++this.generation;clear(container);container.classList.remove('sm-editor');
    let detection,config:CanonicalStateMotionConfig;
    try{
      detection=await this.adapter.detectSelection(this.instanceChoices);
      if(generation!==this.generation)return;
      const multiple=detection.multipleInstances??[];
      const selectedCount=detection.supported.length+detection.unsupported.length;
      if(multiple.length&&selectedCount===1){
        const {clip:target,targets}=multiple[0];
        const select=el('select',{'aria-label':'StateMotion effect instance','data-action':'effect-instance',class:'sm-select'});
        const blank=el('option',{value:'',text:'Choose an effect instance'});select.append(blank);
        targets.forEach((instance,index)=>select.append(el('option',{value:instance.effectId??'',text:'Instance '+(index+1)+' of '+targets.length})));
        select.value=targets.find(t=>t.effectId===this.instanceChoices.get(target.clipId))?.effectId??'';
        select.addEventListener('change',()=>{
          if(generation!==this.generation)return;
          if(targets.some(t=>t.effectId===select.value))this.instanceChoices.set(target.clipId,select.value);
          else this.instanceChoices.delete(target.clipId);
          return this.render(container);
        });
        container.append(el('label',{class:'sm-instance-picker'},[el('span',{text:'StateMotion instance · effect order'}),select]));
      }else{
        this.instanceChoices.clear();
        if(multiple.length)container.append(el('p',{class:'sm-warn',text:'Clips with multiple StateMotion instances are skipped in batch edits. Select a single clip to choose its instance.'}));
      }
      if(!detection.supported.length){
        const state=el('div');container.append(state);
        showState(state,'','No compatible effect',multiple.length?'Choose a compatible instance on a single selected clip.':detection.unsupported.length?'Apply a preset to selected video clips, or add the native effect first. Older incompatible effects are left unchanged.':'Select a video clip in the timeline. Preset browsing is available even with no selection.');
        const monitor=livePreview(el('div'),()=>{});
        this.stopPreview=monitor.stop;
        container.append(monitor.panel);
        const retry=el('button',{text:'Refresh',class:'sm-btn secondary'});
        retry.addEventListener('click',()=>this.render(container));
        const emptyActions=el('div',{class:'sm-empty-actions'});
        if(this.options.onBrowsePresets){
          const browse=el('button',{class:'sm-btn','data-action':'browse-presets',text:'Browse effect presets'});
          browse.addEventListener('click',()=>this.options.onBrowsePresets?.());
          emptyActions.append(browse);
        }
        emptyActions.append(retry);container.append(emptyActions);
        let addStatus:OperationStatus|undefined;
        const missingCandidates=detection.unsupported.filter(clip=>!multiple.some(m=>m.clip.clipId===clip.clipId));
        if(missingCandidates.length){
          const targets=missingCandidates;
          const add=el('button',{text:'Add StateMotion',class:'sm-btn','data-action':'add'});
          const status=new OperationStatus(container);addStatus=status;
          add.addEventListener('click',()=>status.run(async()=>{
            const result=await this.adapter.addMissing(targets);
            this.options.onOperation?.(result);
            if(result.applied.length){
              this.notice=result.applied.length+' added, '+result.failed.length+' failed, '+result.skipped.length+' skipped.';
              await this.render(container);
            }else status.element.textContent='No effect added. Check clip selection and native plug-in installation.';
          }));
          emptyActions.append(add);container.append(status.element);
        }
        this.watch(container,generation,addStatus);
        return;
      }
      config=await this.adapter.readState(detection.supported[0]);
    }catch{if(generation===this.generation)showState(container,'','Could not read selection','Editing is unavailable. Refresh the Inspector to retry.');return;}
    if(generation!==this.generation)return;
    container.classList.add('sm-editor');
    const clip=detection.supported[0],snapshot={...config.parameters};
    const refresh=el('button',{text:'Refresh','data-action':'refresh'});
    refresh.addEventListener('click',()=>this.render(container));
    const compatible=detection.supported.length;
    const selected=compatible+detection.unsupported.length;
    const heading=el('div',{class:'sm-edit-heading'},[
      el('small',{class:'sm-editor-kicker',text:`${compatible} compatible video clip${compatible===1?'':'s'} · ${selected} selected`}),
      el('strong',{text:'State editor'}),
      el('small',{class:'sm-editor-scope',text:compatible>1?'Canvas and values edit the first clip. State actions apply to compatible selection.':'Editing a compatible StateMotion effect.'}),
    ]);
    container.append(el('div',{class:'sm-edit-head','data-multi':String(compatible>1)},[heading,refresh]));
    if(detection.unsupported.length)container.append(el('p',{class:'sm-warn',text:`${detection.unsupported.length} selected video clip(s) are unavailable or incompatible; batch state actions skip them.`}));
    const tools=el('div',{class:'sm-tools'});
    const preview=statePreview(snapshot,async(patch)=>{
      await write(patch,()=>preview.refresh());
      for(const id of Object.keys(patch))syncInputs.get(id)?.();
    });
    const monitor=livePreview(preview.panel,()=>{preview.cancelGesture();preview.pause();});
    this.stopPreview=()=>{monitor.stop();preview.dispose();};
    const syncInputs=new Map<string,()=>void>();
    const status=new OperationStatus(container);
    status.element.textContent=this.notice?'Last Inspector operation — '+this.notice:'';
    container.append(el('div',{class:'sm-edit-feedback'},[
      el('small',{class:'sm-hint',text:'Choose A or B, then drag using Move, Scale, Rotate or Anchor. The sample is illustrative; check the Program Monitor for actual footage.'}),
      status.element,
    ]));
    const transfers=el('div',{class:'sm-transfers'});
    const split=el('input',{class:'sm-divider',type:'range',min:'28',max:'62',value:'43','aria-label':'Preview width'});
    split.addEventListener('input',()=>{monitor.panel.style.flexBasis=split.value+'%';});
    const bench=el('div',{class:'sm-workbench'},[el('div',{class:'sm-top-deck'},[monitor.panel,transfers]),split,tools]);
    container.append(bench);
    const reportResult=(report:ApplyReport)=>{
      this.notice=`${report.applied.length} updated, ${report.failed.length} failed, ${report.skipped.length} skipped.`;status.element.textContent=this.notice;
      this.options.onOperation?.(report);
    };
    const actions=el('div',{class:'sm-actionbar'}),quick=el('div',{class:'sm-actionbar'});
    const stateActions=el('div',{class:'sm-editor-quick'},[el('strong',{class:'sm-section-label',text:'State actions'}),quick]);
    tools.append(stateActions);
    const action=(label:string,id:string,run:()=>Promise<void>,parent=actions)=>{
      const button=el('button',{class:'sm-btn secondary',text:label,'data-action':id});
      button.addEventListener('click',()=>status.run(async()=>{if(generation!==this.generation)throw Error('View changed');await run();}));
      parent.append(button);return button;
    };
    const apply=action('Apply last preset','apply',async()=>{if(this.lastPreset){reportResult(await this.adapter.applyPresetToSelection(this.lastPreset,detection.supported.map(c=>c.clipId),new Map(detection.supported.filter(c=>c.effectId).map(c=>[c.clipId,c.effectId!]))));if(generation===this.generation)await this.render(container);}});
    apply.disabled=!this.lastPreset;
    for(const [label,id] of [['Copy A → B','copy-a-b'],['Swap A/B','swap'],['Copy B → A','copy-b-a']] as const){
      action(label,id,async()=>{
        reportResult(await this.adapter.runSelectionAction(id,detection.supported));
        if(generation===this.generation)await this.render(container);
      },quick);
    }
    const parameters=el('div',{class:'sm-parameters'},[el('strong',{text:'Parameters'})]);
    tools.append(parameters);
    const reset=action('Reset All','reset',async()=>{
      if(!await this.options.confirmReset?.()||generation!==this.generation){status.element.textContent='Reset canceled.';return;}
      reportResult(await this.adapter.runSelectionAction('reset',detection.supported));if(generation===this.generation)await this.render(container);
    },parameters);
    reset.disabled=!this.options.confirmReset;
    const remove=action('Remove effect','remove',async()=>{
      if(!await this.options.confirmRemoval?.()||generation!==this.generation){status.element.textContent='Removal canceled.';return;}
      reportResult(await this.adapter.runSelectionAction('remove',detection.supported));if(generation===this.generation)await this.render(container);
    });remove.disabled=!this.options.confirmRemoval;
    const capture=action('Capture preset','capture',async()=>{
      const name=await this.options.promptName?.('My StateMotion preset');if(!name?.trim()||!this.repository||generation!==this.generation){status.element.textContent='Preset capture canceled.';return;}
      const selected=await this.adapter.detectSelection(this.instanceChoices);if(!selected.supported.some(c=>c.clipId===clip.clipId&&c.effectId===clip.effectId))throw new Error('Selection changed');
      const state=await this.adapter.readState(clip),contract=await this.adapter.getContract(clip);
      if(generation!==this.generation)throw Error('View changed');
      await this.repository.create({...buildUserPresetFromConfig(state,contract),name:name.trim()});
      status.element.textContent='Preset saved to your library.';
    });capture.disabled=!this.repository||!this.options.promptName;
    const copyPanel=el('div',{class:'sm-compact'});
    const createButton=(parent:HTMLElement,text:string,id:string,run:()=>Promise<void>)=>{
      const button=el('button',{text,'data-action':id});
      button.addEventListener('click',()=>status.run(async()=>{if(generation!==this.generation)throw Error('View changed');await run();}));parent.append(button);return button;
    };
    const held=el('small',{text:this.clipboard?'Settings held':'Clipboard empty'});
    createButton(copyPanel,'Copy','copy',async()=>{
      const current=await this.adapter.readState(clip);
      this.clipboard={...current.parameters};held.textContent='Settings held';
      status.element.textContent='Copied first clip settings.';
    });
    copyPanel.append(held);
    const checks=el('div',{class:'sm-compact'},[el('small',{text:'Include'})]);
    for(const key of groups){
      const check=el('input',{type:'checkbox','aria-label':'Include '+key});
      check.checked=this.include.has(key);
      check.addEventListener('change',()=>{if(check.checked)this.include.add(key);else this.include.delete(key);});
      checks.append(el('label',{},[check,el('span',{text:key==='motionBlur'?'Blur':key})]));
    }
    const paste=el('div',{class:'sm-compact'},[el('small',{text:'Paste'})]);
    for(const route of routes)createButton(paste,route,'paste-'+route,async()=>{
      if(!this.clipboard){status.element.textContent='Copy settings first.';return;}
      const values=transfer(this.clipboard,route,this.include);
      if(!Object.keys(values).length){status.element.textContent='Include a group for this paste.';return;}
      reportResult(await this.adapter.paste(detection.supported,values));
      await this.render(container);
    });
    const transferSections=[this.section('Copy / Paste',[copyPanel,checks,paste],true)];
    const batch=el('div',{class:'sm-compact'});
    let matches:ClipRef[]=[],baseline:ParameterValues={};
    const count=el('small',{text:clip.effectId?'Batch updates require a single instance per clip.':'Find matches before editing the first clip.'});
    createButton(batch,'Find matching','find',async()=>{
      matches=[];baseline={...snapshot};
      matches=await this.adapter.findMatches(clip,baseline);
      count.textContent=matches.length+' other matching clips';
      status.element.textContent=count.textContent;
    });
    createButton(batch,'Select in timeline','select-matches',async()=>{
      if(!matches.length){status.element.textContent='Find matches first.';return;}
      await this.adapter.selectMatches(clip,matches,baseline);
      status.element.textContent='Source and matches selected.';
    });
    createButton(batch,'Update matching','update-matches',async()=>{
      if(!matches.length){status.element.textContent='Find matches first.';return;}
      if(sameSettings(baseline,snapshot)){status.element.textContent='Edit the source first.';return;}
      const current=await this.adapter.readState(clip);
      if(generation!==this.generation||!sameSettings(current.parameters,snapshot))throw Error('Refresh required');
      await this.adapter.selectMatches(clip,matches,baseline);
      if(generation!==this.generation)throw Error('View changed');
      const result=await this.adapter.paste(matches,snapshot,baseline);
      reportResult(result);
      matches=matches.filter(c=>result.failed.includes(c.clipId));
      count.textContent=matches.length+' remaining';
    });
    if(clip.effectId)for(const button of batch.querySelectorAll('button'))button.disabled=true;
    transferSections.push(this.section('Batch update',[batch,count]),this.section('Clip actions',[actions]));
    let syncCurve=()=>{};

    const write=async(values:Record<string,ParameterValue>,restore:()=>void,refreshAfter=false)=>status.run(async()=>{
      try{
       if(generation!==this.generation)throw Error('View changed');
       await this.adapter.writeParameters(clip,values,{...snapshot});
       if(generation!==this.generation)return;
       Object.assign(snapshot,values);preview.refresh();monitor.refresh();syncCurve();
       this.notice='First clip parameters updated.';status.element.textContent=this.notice;
       this.options.onOperation?.({applied:[clip.clipId],failed:[],skipped:[],reasons:{}});
       if(refreshAfter&&generation===this.generation)await this.render(container);
      }
      catch(error){restore();this.options.onOperation?.({applied:[],failed:[clip.clipId],skipped:[],reasons:{[clip.clipId]:'Parameter write failed'}});throw error;}
    });
    const field=(binding:ParameterBinding):HTMLElement=>{
      const id=binding.logicalId,value=()=>snapshot[id]??canonicalDefault(id)!;
      const label=binding.wireName.replace(/^SM /,'');
      const wrap=el('label',{class:'sm-control-row'},[el('span',{class:'sm-control-label',text:label})]);
      const common={'data-param':id,'aria-label':label};
      if(binding.nativeType==='POINT'){
        const fields:Record<string,HTMLInputElement>={};
        const point=()=>typeof value()==='string'?{x:.5,y:.5}:value() as {x:number;y:number};
        for(const axis of ['x','y'] as const){
          const input=el('input',{...common,'data-axis':axis,type:'number',step:'any',class:'sm-input',value:displayNumber(point()[axis]*100),'aria-label':label+' '+axis+' (%)'});
          fields[axis]=input;
          input.addEventListener('change',()=>{const number=Number(input.value);if(!input.value.trim()||!Number.isFinite(number)){input.value=displayNumber(point()[axis]*100);return;}
            return write({[id]:{...point(),[axis]:number/100}},()=>{input.value=displayNumber(point()[axis]*100);});});wrap.append(input);
        }
        syncInputs.set(id,()=>{for(const axis of ['x','y'] as const)fields[axis].value=displayNumber(point()[axis]*100);});
        wrap.append(el('span',{text:'%'}));return wrap;
      }
      if(binding.nativeType==='POPUP'){
        const select=el('select',{...common,class:'sm-select'});
        ENUMS[binding.enumRef].forEach((text,index)=>{const option=el('option',{text,value:String(index)});option.selected=index===value();select.append(option);});select.value=String(value());
        select.addEventListener('change',()=>write({[id]:Number(select.value)},()=>{select.value=String(value());}));wrap.append(select);return wrap;
      }
      if(binding.nativeType==='CHECKBOX'){
        const checkbox=el('input',{...common,type:'checkbox'});checkbox.checked=value()===true;
        checkbox.addEventListener('change',()=>write({[id]:checkbox.checked},()=>{checkbox.checked=value()===true;}));wrap.append(checkbox);return wrap;
      }
      if(binding.nativeType==='COLOR'){
        const input=el('input',{...common,type:'color',value:String(value())});
        input.addEventListener('change',()=>write({[id]:input.value},()=>{input.value=String(value());}));wrap.append(input);return wrap;
      }
      const percent=/^(transform\.(scale|opacity)|crop\.|shadow\.opacity|glow\.amount|transition\.(manualProgress|anticipation|overshoot))/.test(id);
      const factor=binding.nativeType==='ANGLE'?180/Math.PI:percent?100:1;
      const input=el('input',{...common,type:'number',step:id==='motionBlur.samples'?'1':'any',class:'sm-input',value:displayNumber(Number(value())*factor)});
      if(binding.nativeType==='FLOAT_SLIDER'){input.min=String(binding.validMin);input.max=String(binding.validMax);}
      const shape=id==='transition.anticipation'||id==='transition.overshoot';
      const slider=shape?el('input',{class:'sm-shape',type:'range',min:'0',max:'100',step:'0.1',value:input.value,'aria-label':label+' percent'}):null;
      const restore=()=>{
        input.value=displayNumber(Number(value())*factor);
        if(slider)slider.value=input.value;
      };
      syncInputs.set(id,restore);
      const commit=()=>{
        const number=Number(input.value);
        if(!input.value.trim()||!Number.isFinite(number)){restore();return;}
        if(slider)slider.value=input.value;
        return write({[id]:number/factor},restore);
      };
      if(slider){
        wrap.classList.add('sm-shape-row');
        slider.addEventListener('input',()=>{input.value=slider.value;});
        slider.addEventListener('change',()=>{input.value=slider.value;return commit();});
        wrap.append(slider);
      }
      input.addEventListener('change',commit);
      wrap.append(input,el('span',{class:'sm-input-unit',text:binding.nativeType==='ANGLE'?'°':percent?'%':id.endsWith('Seconds')?'s':''}));return wrap;
    };
    const row=(binding:ParameterBinding)=>{
      const id=binding.logicalId;
      const input=field(binding);
      const line=el('div',{class:'sm-field'},[input]);
      const value=canonicalDefault(id);
      if(value!==undefined){
        const reset=el('button',{class:'sm-field-reset',type:'button',text:'↺','aria-label':'Reset '+binding.wireName,'data-default':id});
        reset.addEventListener('click',async()=>{
          await write({[id]:value},()=>{},true);
        });
        line.append(reset);
      }
      return line;
    };
    for(const [prefix,title] of [['transition.','Transition'],['motionBlur.','Motion Blur'],['transform.','Transform'],['crop.','Crop & Mask'],['stroke.','Stroke'],['glow.','Glow'],['shadow.','Drop Shadow']]){
      const bindings=BINDINGS.filter(b=>b.logicalId.startsWith(prefix));
      if(prefix==='transition.'){
        const order=['durationSeconds','delaySeconds','alignment','mode','easing'];
        const rank=(b:ParameterBinding)=>{const i=order.indexOf(b.logicalId.slice(prefix.length));return i<0?order.length:i;};
        bindings.sort((a,b)=>rank(a)-rank(b));
      }
      const controls=bindings.filter(b=>!/[.][ab]$/.test(b.logicalId)).map(row);
      if(prefix==='transition.'){
        const ids=['transition.curveX1','transition.curveY1','transition.curveX2','transition.curveY2'];
        const editor=new CurveEditor(curve=>{
          void write({...Object.fromEntries(ids.map((id,index)=>[id,curve[index]])),'transition.easing':4},syncCurve);
        });
        syncCurve=()=>{
          const curve=ids.map(id=>Number(snapshot[id]??canonicalDefault(id)));
          editor.setCurve(curve);
          const ease=Number(snapshot['transition.easing']??canonicalDefault('transition.easing'));
          const normalized={...snapshot,'transition.mode':0,'transition.alignment':2};
          const shaped=snapshot['transition.anticipation']||snapshot['transition.overshoot'];
          editor.setResponse(ease===4&&!shaped?null:createProgressSample({parameters:normalized}),ease===4);
          bindings.forEach((binding,i)=>{
            const id=binding.logicalId;
            const visible=id.startsWith('transition.curve')?ease===4:
              id.startsWith('transition.spring.')?ease===5:
              id.startsWith('transition.bounce.')?ease===6:
              id==='transition.manualProgress'?snapshot['transition.mode']===6:true;
            timing.children[i].setAttribute('style',visible?'':'display:none');
          });
          for(const id of [...ids,'transition.easing']){
            const field=container.querySelector<HTMLInputElement>('[data-param="'+id+'"]');
            if(field)field.value=displayNumber(Number(snapshot[id]??canonicalDefault(id)));
          }
        };
        const timing=el('div',{class:'sm-timing'},controls);
        controls.splice(0,controls.length,el('div',{class:'sm-easing-grid'},[timing,editor.getElement()]));
      }
      if(bindings.some(b=>b.logicalId.endsWith('.a'))){
        const pair=el('div',{class:'sm-pair'});
        const rows=bindings.filter(b=>b.logicalId.endsWith('.a'));
        const routes=el('div',{class:'sm-row-routes'},[el('strong',{text:'⇄','aria-hidden':'true'})]);
        for(const a of rows){
          const left=a.logicalId,right=left.slice(0,-1)+'b';
          const group=el('div',{class:'sm-row-buttons'});
          if(bindings.some(b=>b.logicalId===right)){
            for(const [icon,direction] of [['→','Copy A to B'],['⇄','Swap A and B'],['←','Copy B to A']]){
              const name=direction+' · '+a.wireName.replace(/^SM /,'');
              const button=el('button',{type:'button',title:name,'aria-label':name,text:icon,'data-route':icon,'data-pair':left});
              button.addEventListener('click',async()=>{
                const patch:ParameterValues={};
                if(icon!=='←')patch[right]=snapshot[left]??canonicalDefault(left)!;
                if(icon!=='→')patch[left]=snapshot[right]??canonicalDefault(right)!;
                await write(patch,()=>{},true);
              });
              group.append(button);
            }
          }
          routes.append(group);
        }
        for(const state of ['a','b']){
          if(state==='b')pair.append(routes);
          pair.append(el('div',{class:'sm-state-parameters','data-state':state,'aria-label':'Numeric parameters for State '+state.toUpperCase()},[
            el('strong',{class:'sm-state-parameters-title',text:state.toUpperCase()}),...bindings.filter(b=>b.logicalId.endsWith('.'+state)).map(row)]));
        }
        controls.push(pair);
      }
      const primary=prefix==='transform.'||prefix==='transition.';
      tools.append(this.section(title,controls,primary));
    }
    transfers.append(...transferSections);
    syncCurve();
    this.watch(container,generation,status,preview.cancelGesture,async()=>{
      // An event is only a hint. Re-read actual selection and values.
      // Our own committed edits may also emit DIRTY; don't tear down the live
      // monitor or lose focus if the confirmed snapshot is unchanged.
      const fresh=await this.adapter.detectSelection(this.instanceChoices);
      const keys=(clips:ClipRef[])=>clips.map(c=>c.clipId+'/'+(c.effectId??'')).join('|');
      if(keys(fresh.supported)!==keys(detection.supported)||keys(fresh.unsupported)!==keys(detection.unsupported))return false;
      return sameSettings((await this.adapter.readState(clip)).parameters,snapshot);
    });
  }
}
