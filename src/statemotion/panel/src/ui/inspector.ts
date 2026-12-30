import {cropOffset} from '../domain/cropOffset.ts';
import {createProgressSample} from '../preview/previewCard.ts';
import {statePreview} from './statePreview.ts';
import {routes,transfer,sameSettings} from '../domain/transfer.ts';
import type {ClipRef} from '../host/premiereAdapter.ts';
import type {ParameterValues} from '../domain/presetSchema.ts';
// Inspector edits canonical values; native units and transactions stay in the host seam.
import { el, clear, showState, accordion } from './components.ts';
import { OperationStatus } from './operationStatus.ts';
import { CurveEditor } from './curveEditor.ts';
import { BINDINGS, type ParameterBinding } from '../../../../../shared/generated/parameterBindings.ts';
import { canonicalDefault } from '../domain/parameterValues.ts';
import { type ParameterValue, type CanonicalStateMotionConfig } from '../domain/presetSchema.ts';
import type { PremiereAdapter, ApplyReport } from '../host/premiereAdapter.ts';
export interface InspectorOptions {
  onBrowsePresets?:()=>void|Promise<void>;
  confirmReset?:()=>Promise<boolean>;
  onOperation?:(report:ApplyReport)=>void;
}
const ENUMS:Record<string,string[]>={ProgressMode:['A to B','B to A','A to B to A','B to A to B','Hold A','Hold B','Manual'],AlignmentMode:['Clip Start','Clip End','Entire Clip'],EasingMode:['Linear','Ease In','Ease Out','Ease In/Out','Bezier','Spring','Bounce']};
const displayNumber=(value:number)=>String(Number(value.toFixed(6)));
export class InspectorView {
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
  private heldLabel='Clipboard empty';
  private separateScale=false;
  private instanceChoices=new Map<string,string>();
  private readonly copyGroups=['transform','crop','stroke','shadow'];
  private include=new Set(this.copyGroups);
  private notice='';
  private previewWidth=43;
  private expandedSections=new Map<string,boolean>();
  private section(title:string,content:HTMLElement[],defaultOpen=false):HTMLElement{
    return accordion(title,content,this.expandedSections.get(title)??defaultOpen,open=>this.expandedSections.set(title,open));
  }
  constructor(private adapter:PremiereAdapter,private options:InspectorOptions={}){}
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
    const size=await this.adapter.frameSize?.();
    if(generation!==this.generation)return;
    container.classList.add('sm-editor');
    const clip=detection.supported[0],snapshot={...config.parameters};
    const refresh=el('button',{text:'Refresh','data-action':'refresh'});
    refresh.addEventListener('click',()=>this.render(container));
    const compatible=detection.supported.length;
    if(compatible>1)container.append(el('small',{class:'sm-editor-scope',text:'Parameter edits affect the first clip. Reset and paste affect all '+compatible+' compatible clips.'}));
    if(detection.unsupported.length)container.append(el('p',{class:'sm-warn',text:`${detection.unsupported.length} selected video clip(s) are unavailable or incompatible; batch state actions skip them.`}));
    const tools=el('div',{class:'sm-tools'});
    const preview=statePreview(snapshot,undefined,size);
    const monitor=el('div',{class:'sm-monitor'},[
      el('div',{class:'sm-preview-title'},[el('strong',{text:'Preview'}),refresh]),preview.panel,
    ]);
    const status=new OperationStatus(container);
    status.element.textContent=this.notice?'Last Inspector operation — '+this.notice:'';
    container.append(status.element);
    const transfers=el('div',{class:'sm-transfers'});
    const split=el('div',{class:'sm-divider',role:'separator',tabindex:'0','aria-label':'Preview size',
      'aria-orientation':'horizontal','aria-valuemin':'28','aria-valuemax':'62',title:'Drag to resize preview. Double-click to reset.'});
    const resize=(width:number)=>{
      this.previewWidth=Math.max(28,Math.min(62,Math.round(width)));
      monitor.style.flexBasis=this.previewWidth+'%';
      split.setAttribute('aria-valuenow',String(this.previewWidth));
    };
    resize(this.previewWidth);
    split.addEventListener('dblclick',()=>resize(43));
    split.addEventListener('keydown',e=>{
      const keys:Record<string,number>={ArrowUp:this.previewWidth-2,ArrowDown:this.previewWidth+2,Home:28,End:62,Enter:43};
      if(Object.hasOwnProperty.call(keys,e.key)){e.preventDefault();resize(keys[e.key]);}
    });
    let drag:{id:number;y:number;base:number;scale:number}|undefined;
    split.addEventListener('pointerdown',e=>{
      if(e.button!==0||drag||!split.setPointerCapture)return;
      const h=preview.panel.querySelector('.sm-stage')?.getBoundingClientRect().height;
      if(!h)return;
      drag={id:e.pointerId,y:e.clientY,base:this.previewWidth,scale:this.previewWidth/h};
      split.setPointerCapture?.(e.pointerId);
    });
    split.addEventListener('pointermove',e=>{
      if(drag&&drag.id===e.pointerId)resize(drag.base+(e.clientY-drag.y)*drag.scale);
    });
    for(const event of ['pointerup','pointercancel','lostpointercapture'] as const)
      split.addEventListener(event,e=>{
        if(!drag||drag.id!==e.pointerId)return;
        if(event==='pointercancel')resize(drag.base);
        drag=undefined;
      });
    // Some UXP hosts expose mouse events without pointer capture.
    let endDrag=()=>{};
    split.addEventListener('mousedown',e=>{
      if(drag||e.button!==0)return;
      const h=preview.panel.querySelector('.sm-stage')?.getBoundingClientRect().height;
      if(!h)return;
      endDrag();
      const startY=e.clientY,base=this.previewWidth;
      const move=(event:MouseEvent)=>resize(base+(event.clientY-startY)*base/h);
      const end=()=>{
        document.removeEventListener('mousemove',move);
        document.removeEventListener('mouseup',end);
        globalThis.removeEventListener?.('blur',end);
      };
      document.addEventListener('mousemove',move);
      document.addEventListener('mouseup',end);
      globalThis.addEventListener?.('blur',end);
      endDrag=end;
    });
    this.stopPreview=()=>{endDrag();preview.dispose();};
    const bench=el('div',{class:'sm-workbench'},[el('div',{class:'sm-top-deck'},[monitor,transfers]),split,tools]);
    container.append(bench);
    const reportResult=(report:ApplyReport)=>{
      this.notice=`${report.applied.length} updated, ${report.failed.length} failed, ${report.skipped.length} skipped.`;status.element.textContent=this.notice;
      this.options.onOperation?.(report);
    };
    const parameters=el('div',{class:'sm-parameters'},[el('strong',{text:'Parameters'})]);
    tools.append(parameters);
    const reset=el('button',{text:'Reset All','data-action':'reset'});
    parameters.append(reset);
    reset.disabled=!this.options.confirmReset;
    reset.addEventListener('click',()=>status.run(async()=>{
      if(!await this.options.confirmReset?.()||generation!==this.generation){status.element.textContent='Reset canceled.';return;}
      reportResult(await this.adapter.runSelectionAction('reset',detection.supported));
      if(generation===this.generation)await this.render(container);
    }));
    const copyPanel=el('div',{class:'sm-compact'});
    const createButton=(parent:HTMLElement,text:string,id:string,run:()=>Promise<void>)=>{
      const button=el('button',{text,'data-action':id});
      button.addEventListener('click',()=>status.run(async()=>{if(generation!==this.generation)throw Error('View changed');await run();}));parent.append(button);return button;
    };
    const held=el('small',{class:'sm-held',text:this.heldLabel,title:this.heldLabel});
    createButton(copyPanel,'Copy','copy',async()=>{
      const current=await this.adapter.readState(clip);
      const name=await this.adapter.clipName?.(clip);
      if(generation!==this.generation)return;
      this.clipboard={...current.parameters};
      this.heldLabel=name?'Held · '+name:'Settings held';
      held.textContent=this.heldLabel;held.title=this.heldLabel;
      status.element.textContent='Copied first clip settings.';
    });
    copyPanel.append(held);
    const checks=el('div',{class:'sm-compact'},[el('small',{text:'Include'})]);
    for(const key of this.copyGroups){
      const check=el('input',{type:'checkbox','aria-label':'Include '+key});
      check.checked=this.include.has(key);
      check.addEventListener('change',()=>{if(check.checked)this.include.add(key);else this.include.delete(key);});
      checks.append(el('label',{},[check,el('span',{text:key})]));
    }
    const paste=el('div',{class:'sm-compact'},[el('small',{text:'Paste'})]);
    for(const route of routes)createButton(paste,route,'paste-'+route,async()=>{
      if(!this.clipboard){status.element.textContent='Copy settings first.';return;}
      const selected=route==='Transition'||route==='Anchor'?new Set([route.toLowerCase()]):this.include;
      const values=transfer(this.clipboard,route,selected);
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
      update.textContent='Update matching ('+matches.length+')';
      status.element.textContent=count.textContent;
    });
    const update=createButton(batch,'Update matching','update-matches',async()=>{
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
      update.textContent='Update matching ('+matches.length+')';
    });
    createButton(batch,'Select in timeline','select-matches',async()=>{
      if(!matches.length){status.element.textContent='Find matches first.';return;}
      await this.adapter.selectMatches(clip,matches,baseline);
      status.element.textContent='Source and matches selected.';
    });
    if(clip.effectId)for(const button of batch.querySelectorAll('button'))button.disabled=true;
    transferSections.push(this.section('Batch update',[batch,count]));
    let syncCurve=()=>{};
    let syncAnchor=()=>{};
    const refreshFields=new Map<string,()=>void>();
    const offsetRefreshers:Array<()=>void>=[];
    const equalScale=()=>['a','b'].every(side=>
      (snapshot['transform.scaleX.'+side]??1)===(snapshot['transform.scaleY.'+side]??1));
    let linked=!this.separateScale&&equalScale();
    const symmetry=new Set<string>();
    const opposite:Record<string,string>={left:'right',right:'left',top:'bottom',bottom:'top'};

    const write=async(values:Record<string,ParameterValue>,restore:()=>void)=>status.run(async()=>{
      try{
       if(generation!==this.generation)throw Error('View changed');
       // Link opposing edges in a single undoable host transaction.
       for(const [id,value] of Object.entries(values)){
         const [group,edge,side]=id.split('.');
         if(linked&&group==='transform'&&edge==='scaleX')values['transform.scaleY.'+side]=value;
         if(group==='crop'&&opposite[edge]&&symmetry.has(side))values['crop.'+opposite[edge]+'.'+side]=value;
       }
       await this.adapter.writeParameters(clip,values,{...snapshot});
       if(generation!==this.generation)return;
       Object.assign(snapshot,values);preview.refresh();syncCurve();syncAnchor();
       this.notice='';status.element.textContent='';
       this.options.onOperation?.({applied:[clip.clipId],failed:[],skipped:[],reasons:{}});
       for(const id of Object.keys(values))refreshFields.get(id)?.();
       offsetRefreshers.forEach(sync=>sync());
      }
      catch(error){restore();this.options.onOperation?.({applied:[],failed:[clip.clipId],skipped:[],reasons:{[clip.clipId]:'Parameter write failed'}});throw error;}
    });
    let scaleButton:HTMLButtonElement|undefined;
    const field=(binding:ParameterBinding):HTMLElement=>{
      const id=binding.logicalId,value=()=>snapshot[id]??canonicalDefault(id)!;
      const label=binding.wireName.replace(/^SM /,'');
      const caption=id==='transition.easing'?'Easing Type':label.replace(/ [AB]$/,'').replace(/^Crop /,'');
      const toggle=id==='transform.scaleX.a'?scaleButton:undefined;
      const wrap=toggle
        ?el('div',{class:'sm-control-row'},[el('span',{class:'sm-control-label'},[toggle])])
        :el('label',{class:'sm-control-row'},[el('span',{class:'sm-control-label',text:caption})]);
      const common={'data-param':id,'aria-label':label};
      if(binding.nativeType==='POINT'){
        const fields:Record<string,HTMLInputElement>={};
        const point=()=>typeof value()==='string'?{x:.5,y:.5}:value() as {x:number;y:number};
        const pixels=size&&id.startsWith('transform.position.');
        const factor=(axis:'x'|'y')=>pixels?size![axis==='x'?'width':'height']:100;
        const unit=pixels?'px':'%';
        for(const axis of ['x','y'] as const){
          const input=el('input',{...common,'data-axis':axis,type:'number',step:'any',class:'sm-input',value:displayNumber(point()[axis]*factor(axis)),'aria-label':label+' '+axis+' ('+unit+')'});
          fields[axis]=input;
          input.addEventListener('change',()=>{const number=Number(input.value);if(!input.value.trim()||!Number.isFinite(number)){input.value=displayNumber(point()[axis]*factor(axis));return;}
            return write({[id]:{...point(),[axis]:number/factor(axis)}},()=>{input.value=displayNumber(point()[axis]*factor(axis));});});wrap.append(input);
        }
        refreshFields.set(id,()=>{for(const axis of ['x','y'] as const)fields[axis].value=displayNumber(point()[axis]*factor(axis));});
        wrap.append(el('span',{text:unit}));return wrap;
      }
      if(binding.nativeType==='POPUP'){
        const select=el('select',{...common,class:'sm-select'});
        ENUMS[binding.enumRef].forEach((text,index)=>{const option=el('option',{text,value:String(index)});option.selected=index===value();select.append(option);});select.value=String(value());
        refreshFields.set(id,()=>{select.value=String(value());});
        select.addEventListener('change',()=>write({[id]:Number(select.value)},()=>{select.value=String(value());}));wrap.append(select);return wrap;
      }
      if(binding.nativeType==='CHECKBOX'){
        const checkbox=el('input',{...common,type:'checkbox'});checkbox.checked=value()===true;
        refreshFields.set(id,()=>{checkbox.checked=value()===true;});
        checkbox.addEventListener('change',()=>write({[id]:checkbox.checked},()=>{checkbox.checked=value()===true;}));wrap.append(checkbox);return wrap;
      }
      if(binding.nativeType==='COLOR'){
        const input=el('input',{...common,type:'color',value:String(value())});
        refreshFields.set(id,()=>{input.value=String(value());});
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
      refreshFields.set(id,restore);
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
      if(id.startsWith('transform.scaleY.'))line.classList.add('sm-scale-y');
      const value=canonicalDefault(id);
      if(value!==undefined){
        const reset=el('button',{class:'sm-field-reset',type:'button',text:'↺','aria-label':'Reset '+binding.wireName,'data-default':id});
        reset.addEventListener('click',async()=>{
          await write({[id]:value},()=>{});
        });
        line.append(reset);
      }
      return line;
    };
    for(const [prefix,title] of [['transition.','Transition'],['motionBlur.','Motion Blur'],['transform.','Transform'],['crop.','Crop & Mask'],['stroke.','Stroke'],['glow.','Glow'],['shadow.','Drop Shadow']]){
      const bindings=BINDINGS.filter(b=>b.logicalId.startsWith(prefix));
      if(prefix==='transition.'){
        const order=['durationSeconds','delaySeconds','alignment','mode','manualProgress','easing'];
        const rank=(b:ParameterBinding)=>{const i=order.indexOf(b.logicalId.slice(prefix.length));return i<0?order.length:i;};
        bindings.sort((a,b)=>rank(a)-rank(b));
      }
      const controls:HTMLElement[]=bindings.filter(b=>!/[.][ab]$/.test(b.logicalId)).map(row);
      if(prefix==='transition.'){
        const ids=['transition.curveX1','transition.curveY1','transition.curveX2','transition.curveY2'];
        const editor=new CurveEditor(curve=>{
          void write({...Object.fromEntries(ids.map((id,index)=>[id,curve[index]])),'transition.easing':4},syncCurve);
        });
        // Each menu sets one handle of the existing cubic. Preserve the other
        // handle and report Custom after a free drag or external adjustment.
        const handles=[['Linear',1/3,1/3],['Quad',.25,0],['Cubic',.42,0],['Quart',.55,0],['Quint',.64,0]] as const;
        const presets=['Ease Out','Ease In'].map((name,index)=>{
          const select=el('select',{class:'sm-select','aria-label':name});
          const custom=el('option',{value:'custom',text:'Custom'});custom.disabled=true;select.append(custom);
          handles.forEach(([text],i)=>select.append(el('option',{value:String(i),text})));
          const offset=index*2;
          const coordinate=(n:number)=>index?1-n:n;
          const sync=(curve:number[])=>{
            const i=handles.findIndex(([,x,y])=>Math.abs(curve[offset]-coordinate(x))<1e-6&&Math.abs(curve[offset+1]-coordinate(y))<1e-6);
            select.value=i<0?'custom':String(i);
          };
          select.addEventListener('change',()=>{
            const shape=handles[Number(select.value)];
            if(!shape)return;
            return write({[ids[offset]]:coordinate(shape[1]),[ids[offset+1]]:coordinate(shape[2]),'transition.easing':4},syncCurve);
          });
          const label=el('label',{class:'sm-control-row'},[el('span',{class:'sm-control-label',text:name}),select]);
          const reset=el('button',{class:'sm-field-reset',type:'button',text:'↺','aria-label':'Reset '+name});
          reset.addEventListener('click',()=>write({
            [ids[offset]]:canonicalDefault(ids[offset])!,
            [ids[offset+1]]:canonicalDefault(ids[offset+1])!,
          },syncCurve));
          const line=el('div',{class:'sm-field'},[label,reset]);
          return {line,sync};
        });
        const general=controls.slice(0,5);
        const timing=el('div',{class:'sm-timing'},[controls[5],...presets.map(p=>p.line),...controls.slice(6)]);
        const fields=[...controls];
        syncCurve=()=>{
          const curve=ids.map(id=>Number(snapshot[id]??canonicalDefault(id)));
          editor.setCurve(curve);
          const ease=Number(snapshot['transition.easing']??canonicalDefault('transition.easing'));
          for(const preset of presets){preset.sync(curve);preset.line.style.display=ease===4?'':'none';}
          const normalized={...snapshot,'transition.mode':0,'transition.alignment':2};
          const shaped=snapshot['transition.anticipation']||snapshot['transition.overshoot'];
          editor.setResponse(ease===4&&!shaped?null:createProgressSample({parameters:normalized}),ease===4);
          bindings.forEach((binding,i)=>{
            const id=binding.logicalId;
            const visible=id.startsWith('transition.curve')?ease===4:
              id.startsWith('transition.spring.')?ease===5:
              id.startsWith('transition.bounce.')?ease===6:
              id==='transition.manualProgress'?snapshot['transition.mode']===6:true;
            fields[i].setAttribute('style',visible?'':'display:none');
          });
          for(const id of [...ids,'transition.easing']){
            const field=container.querySelector<HTMLInputElement>('[data-param="'+id+'"]');
            if(field)field.value=displayNumber(Number(snapshot[id]??canonicalDefault(id)));
          }
        };
        controls.splice(0,controls.length,el('div',{class:'sm-transition-main'},general),
          this.section('Easing',[el('div',{class:'sm-easing-grid'},[timing,editor.getElement()])],true));
      }
      if(bindings.some(b=>b.logicalId.endsWith('.a'))){
        const pair=el('div',{class:'sm-pair'});
        if(prefix==='transform.'){
          const link=el('button',{class:'sm-link-scale',type:'button','aria-label':'Uniform Scale'});
          const showScale=()=>{
            pair.setAttribute('data-uniform',String(linked));
            link.setAttribute('aria-pressed',String(linked));
            link.title=linked?'Edit X and Y separately':'Link equal X and Y values';
            link.textContent=linked?'Scale ▸':'Scale X ▾';
          };
          link.addEventListener('click',()=>{
            if(!linked&&!equalScale()){
              status.element.textContent='Match X and Y in each state before linking scale.';
              return;
            }
            linked=!linked;this.separateScale=!linked;showScale();
          });
          showScale();
          const menu=el('select',{class:'sm-select','aria-label':'Anchor Point'});
          const custom=el('option',{value:'custom',text:'Custom'});custom.disabled=true;menu.append(custom);
          const names=['Top Left','Top','Top Right','Left','Center','Right','Bottom Left','Bottom','Bottom Right'];
          const points=names.map((text,i)=>{
            menu.append(el('option',{text,value:String(i)}));
            return {x:i%3/2,y:Math.floor(i/3)/2};
          });
          const point=(id:string)=>{
            const value=snapshot[id];
            return typeof value==='object'?value:{x:.5,y:.5};
          };
          syncAnchor=()=>{
            const index=points.findIndex(p=>['a','b'].every(side=>{
              const anchor=point('transform.anchor.'+side);
              return Math.abs(anchor.x-p.x)<1e-6&&Math.abs(anchor.y-p.y)<1e-6;
            }));
            menu.value=index<0?'custom':String(index);
          };
          const setPivot=async(index:number)=>{
            const next=points[index];
            if(!next)return syncAnchor();
            const patch:ParameterValues={};
            const aspect=size?size.width/size.height:16/9;
            for(const side of ['a','b']){
              const id=(key:string)=>'transform.'+key+'.'+side;
              const value=(key:string)=>Number(snapshot[id(key)]??canonicalDefault(id(key)));
              const anchor=point(id('anchor')),position=point(id('position'));
              const dx=(next.x-anchor.x)*value('scaleX'),dy=(next.y-anchor.y)*value('scaleY');
              const angle=value('rotation'),c=Math.cos(angle),s=Math.sin(angle);
              patch[id('anchor')]={...next};
              patch[id('position')]={x:position.x+c*dx-s*dy/aspect,y:position.y+s*dx*aspect+c*dy};
            }
            await write(patch,syncAnchor);
          };
          menu.addEventListener('change',()=>setPivot(Number(menu.value)));
          const reset=el('button',{type:'button',text:'↺',class:'sm-field-reset','aria-label':'Reset Anchor Point'});
          reset.addEventListener('click',()=>setPivot(4));
          controls.push(el('div',{class:'sm-field sm-pivot-menu'},[el('label',{class:'sm-control-row'},[
            el('span',{class:'sm-control-label',text:'Anchor Point'}),menu]),reset]));
          syncAnchor();
          scaleButton=link;
        }
        if(prefix==='crop.'){
          const flags=el('div',{class:'sm-compact'},[el('span',{text:'Symmetrical Crop'})]);
          for(const state of ['a','b']){
            const link=el('input',{type:'checkbox','aria-label':'Symmetrical Crop '+state.toUpperCase()});
            link.addEventListener('change',async()=>{
              if(!link.checked){symmetry.delete(state);return;}
              const edge=(side:string)=>'crop.'+side+'.'+state;
              const patch:ParameterValues={};
              for(const side of ['left','top']){
                const value=snapshot[edge(side)]??canonicalDefault(edge(side))!;
                if(value!==(snapshot[edge(opposite[side])]??canonicalDefault(edge(opposite[side]))))patch[edge(opposite[side])]=value;
              }
              if(Object.keys(patch).length)await write(patch,()=>{link.checked=false;});
              if(link.checked)symmetry.add(state);
            });
            flags.append(el('label',{},[link,el('span',{text:state.toUpperCase()})]));
          }
          // Resolve both axes against the original snapshot. A swap must
          // compensate each destination's own pivot and keep its crop size.
          const transferOffset=async(routes:[string,string|null][])=>{
            const patch:ParameterValues={};
            for(const [dest,source] of routes){
              for(const axis of ['x','y'] as const){
                const next=source?cropOffset(snapshot,source,axis).offset:0;
                const current=cropOffset(snapshot,dest,axis);
                if(Math.abs(next-current.offset)<1e-10)continue;
                const delta=current.patch(next);
                if(symmetry.has(dest)||!Object.keys(delta).length){
                  status.element.textContent='Unlink Symmetrical Crop and leave enough crop margin on '+dest.toUpperCase()+'.';
                  return;
                }
                const key='transform.anchor.'+dest;
                const pt=delta[key],prev=patch[key];
                if(typeof pt==='object'&&typeof prev==='object')delta[key]={...prev,[axis]:pt[axis]};
                Object.assign(patch,delta);
              }
            }
            if(Object.keys(patch).length)await write(patch,()=>{});
          };
          const offsets=el('div',{class:'sm-offsets'},[el('span',{text:'Content Offset'})]);
          for(const state of ['a','b']){
            const group=el('div',{class:'sm-compact'},[el('span',{text:state.toUpperCase()})]);
            for(const axis of ['x','y'] as const){
              const name='Content Offset '+state.toUpperCase()+' '+axis.toUpperCase();
              const input=el('input',{type:'number',class:'sm-input',step:'any','aria-label':name});
              const sync=()=>{
                const {offset,margin}=cropOffset(snapshot,state,axis);
                input.value=displayNumber(offset*100);
                input.min=displayNumber(-margin*100);input.max=displayNumber(margin*100);
                input.title=name+' (%) · Adjusts crop edges and anchor together';
              };
              offsetRefreshers.push(sync);sync();
              input.addEventListener('change',async()=>{
                const {patch,margin}=cropOffset(snapshot,state,axis);
                const change=patch(Number(input.value)/100);
                if(!input.value.trim()||symmetry.has(state)||!margin||!Object.keys(change).length){
                  sync();
                  status.element.textContent=symmetry.has(state)?'Unlink Symmetrical Crop first.':
                    !margin||margin>=.5?'Crop this axis first and leave some content visible.':
                    'Enter an offset between '+input.min+' and '+input.max+'%.';
                  return;
                }
                await write(change,sync);
              });
              group.append(el('label',{},[el('span',{text:axis.toUpperCase()}),input]));
            }
            const reset=el('button',{type:'button',class:'sm-field-reset',text:'↺','aria-label':'Reset Content Offset '+state.toUpperCase()});
            reset.addEventListener('click',()=>transferOffset([[state,null]]));
            group.append(reset);
            offsets.append(group);
            if(state==='a'){
              const actions=el('div',{class:'sm-row-buttons'});
              for(const [icon,name] of [['→','Copy A to B'],['⇄','Swap A and B'],['←','Copy B to A']]){
                const title=name+' · Content Offset';
                const button=el('button',{type:'button',text:icon,title,'aria-label':title});
                button.addEventListener('click',()=>transferOffset(icon==='→'?[['b','a']]:icon==='←'?[['a','b']]:[['a','b'],['b','a']]));
                actions.append(button);
              }
              offsets.append(actions);
            }
          }
          controls.push(offsets,flags);
        }
        const rows=bindings.filter(b=>b.logicalId.endsWith('.a'));
        const routes=el('div',{class:'sm-row-routes'},[el('strong',{text:'⇄','aria-hidden':'true'})]);
        for(const a of rows){
          const left=a.logicalId,right=left.slice(0,-1)+'b';
          const group=el('div',{class:'sm-row-buttons'});
          if(left==='transform.scaleY.a')group.classList.add('sm-scale-y');
          if(bindings.some(b=>b.logicalId===right)){
            for(const [icon,direction] of [['→','Copy A to B'],['⇄','Swap A and B'],['←','Copy B to A']]){
              const name=direction+' · '+a.wireName.replace(/^SM /,'');
              const button=el('button',{type:'button',title:name,'aria-label':name,text:icon,'data-route':icon,'data-pair':left});
              button.addEventListener('click',async()=>{
                const patch:ParameterValues={};
                if(icon!=='←')patch[right]=snapshot[left]??canonicalDefault(left)!;
                if(icon!=='→')patch[left]=snapshot[right]??canonicalDefault(right)!;
                await write(patch,()=>{});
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
