import {el} from './components.ts';
import {sequenceFrame,SequenceFrameChanged} from '../host/sequenceFrame.ts';
import {createSequenceNavigation,type SequenceNavigation,type SequenceRange} from '../host/sequenceNavigation.ts';

export function livePreview(sample:HTMLElement,pauseSample:()=>void,capture=sequenceFrame,navigation?:SequenceNavigation){
 const toggle=el('button',{type:'button',text:'Live sequence','aria-pressed':'false','data-action':'live',title:'Sample the active Premiere sequence at its playhead'});
 const image=el('img',{class:'sm-live-image',alt:'Active sequence at playhead'});
 const message=el('small',{role:'status'});
 const seek=el('input',{type:'range',min:'0',max:'1000',value:'0','aria-label':'Seek Premiere sequence playhead'});
 seek.disabled=true;
 const seekLabel=el('small',{text:'Timeline seek unavailable'});
 const seekRow=el('label',{class:'sm-timeline-seek', 'aria-label':'Sequence playhead'},[seekLabel,seek]);
 const fit=el('button',{text:'Fit',type:'button','aria-label':'Fit sequence preview'});
 const zoom=el('select',{'aria-label':'Sequence preview zoom',class:'sm-select'});
 for(const [value,label] of [['fit','Fit'],['100','100%'],['150','150%'],['200','200%']])zoom.append(el('option',{value,text:label}));
 zoom.value='fit';
 const backdrop=el('select',{'aria-label':'Sequence preview background',class:'sm-select'});
 for(const [value,label] of [['dark','Dark'],['gray','Gray'],['light','Light']])backdrop.append(el('option',{value,text:label}));
 backdrop.value='dark';
 const viewport=el('div',{class:'sm-live-viewport','data-backdrop':'dark'},[image]);
 const resize=()=>{
  const value=zoom.value;
  image.style.width=value==='fit'?'100%':value+'%';
  image.style.maxHeight=value==='fit'?'280px':'none';
  image.style.maxWidth=value==='fit'?'100%':'none';
 };
 zoom.addEventListener('change',resize);fit.addEventListener('click',()=>{zoom.value='fit';resize();});
 backdrop.addEventListener('change',()=>viewport.setAttribute('data-backdrop',backdrop.value));
 const live=el('div',{class:'sm-live'},[el('div',{class:'sm-live-controls'},[fit,zoom,backdrop]),viewport,message,seekRow]);
 const source=el('small',{class:'sm-status-chip sm-live-source',text:'Illustrative sample'});
 const head=el('div',{class:'sm-monitor-head'},[toggle,source]);
 const panel=el('div',{class:'sm-monitor','data-preview-source':'sample'},[head,sample,live]);
 image.style.display='none';
 live.style.display='none';
 let timer:ReturnType<typeof setTimeout>|undefined;
 let active=false,pending=false,seeking=false,dragging=false,revision=0,lastKey:string|undefined,lastRead=0;
 let range:SequenceRange|undefined;
 let nav=navigation;
 if(!nav)try{nav=createSequenceNavigation();}catch{/* genuine host unavailable */}
 seekRow.style.display=nav?'':'none';
 const showRange=(value:SequenceRange)=>{
  range=value;
  seek.disabled=!active||seeking;
  if(!dragging){
   seek.value=String(Math.round(Math.min(1,value.positionSeconds/value.endSeconds)*1000));
   seekLabel.textContent='Playhead '+value.positionSeconds.toFixed(2)+' s / '+value.endSeconds.toFixed(2)+' s';
  }
 };
 function unavailableSeek(){
  range=undefined;seek.disabled=true;seekLabel.textContent='Timeline seek unavailable';
 }
 function stop(){
  active=false;dragging=false;revision++;clearTimeout(timer);lastKey=undefined;unavailableSeek();
  toggle.setAttribute('aria-pressed','false');toggle.textContent='Live sequence';
  live.style.display='none';sample.style.display='';
  source.textContent='Illustrative sample';panel.setAttribute('data-preview-source','sample');image.style.display='none';
  image.removeAttribute?.('src');
 }
 function unavailable(){
  stop();toggle.textContent='Sequence unavailable · retry';
 }
 async function poll(){
  clearTimeout(timer);
  if(!active||pending||seeking)return;
  if(panel.isConnected===false){stop();return;}
  const request=revision;
  pending=true;
  try{
   if(!document.hidden){
    const frame=await capture(Date.now()-lastRead<2000?lastKey:undefined);
    if(nav&&request===revision&&active&&!dragging){
      try{const state=await nav.read();if(request===revision&&active){
       if(frame?.sequenceId&&frame.sequenceId!==state.sequenceId)throw new SequenceFrameChanged();
       showRange(state);
      }}
      catch(error){if(error instanceof SequenceFrameChanged)throw error;if(request===revision&&active)unavailableSeek();}
    }
    if(frame&&request===revision&&active){
     lastKey=frame.key;lastRead=Date.now();
     image.setAttribute('src',frame.url);
     image.style.display='';source.textContent='Actual sequence frame';panel.setAttribute('data-preview-source','sequence');
     message.textContent=frame.sampleSeconds===undefined?'Composited sequence · sampled (not raw source)':'Composited sequence · sampled at '+frame.sampleSeconds.toFixed(2)+' s (not raw source)';
    }
   }
  }catch(error){
   if(request===revision){
    if(error instanceof SequenceFrameChanged){
     image.removeAttribute?.('src');image.style.display='none';source.textContent='Reading sequence';panel.setAttribute('data-preview-source','reading');lastKey=undefined;unavailableSeek();
     message.textContent='Sequence changed · reading current sequence…';
    }else unavailable();
   }
  }
  finally{
   pending=false;
   if(active&&!seeking)timer=setTimeout(poll,request===revision?250:0);
  }
 }
 seek.addEventListener('input',()=>{
  if(!active||!range||seeking)return;
  dragging=true;seekLabel.textContent='Seek to '+(Number(seek.value)/1000*range.endSeconds).toFixed(2)+' s on release';
 });
 seek.addEventListener('blur',()=>{if(dragging&&!seeking){dragging=false;if(range)showRange(range);}});
 seek.addEventListener('change',async()=>{
  if(!active||!range||seeking||!nav)return;
  const fraction=Number(seek.value)/1000,expected=range,request=++revision;
  seeking=true;dragging=false;seek.disabled=true;clearTimeout(timer);lastKey=undefined;
  try{
   const result=await nav.seek(expected,fraction,()=>active&&request===revision&&panel.isConnected!==false);
   if(active&&request===revision){seeking=false;showRange(result);message.textContent='Playhead verified · sampling…';}
  }catch{
   if(active&&request===revision){unavailableSeek();message.textContent='Seek not verified. Reading current playhead…';}
  }finally{
   seeking=false;if(active){clearTimeout(timer);timer=setTimeout(poll,0);}
  }
 });
 image.addEventListener('error',()=>{if(active)unavailable();});
 toggle.addEventListener('click',()=>{
  if(active){stop();return;}
  pauseSample();active=true;revision++;
  toggle.setAttribute('aria-pressed','true');toggle.textContent='Back to sample';
  sample.style.display='none';live.style.display='';image.style.display='none';
  source.textContent='Reading sequence';panel.setAttribute('data-preview-source','reading');
  message.textContent='Reading active sequence…';
  return poll();
 });
 return {panel,stop,refresh(){if(active){revision++;lastKey=undefined;void poll();}}};
}
