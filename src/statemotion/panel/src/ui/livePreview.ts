import {el} from './components.ts';
import {sequenceFrame} from '../host/sequenceFrame.ts';

export function livePreview(sample:HTMLElement,pauseSample:()=>void,capture=sequenceFrame){
 const toggle=el('button',{text:'Live sequence','aria-pressed':'false','data-action':'live'});
 const image=el('img',{class:'sm-live-image',alt:'Active sequence at playhead'});
 const message=el('small',{role:'status'});
 const live=el('div',{class:'sm-live'},[image,message]);
 const panel=el('div',{class:'sm-monitor'},[toggle,sample,live]);
 live.style.display='none';
 let timer:ReturnType<typeof setTimeout>|undefined;
 let active=false,pending=false,revision=0,lastKey:string|undefined,lastRead=0;
 function stop(){
  active=false;revision++;clearTimeout(timer);lastKey=undefined;
  toggle.setAttribute('aria-pressed','false');toggle.textContent='Live sequence';
  live.style.display='none';sample.style.display='';
  image.removeAttribute?.('src');
 }
 function unavailable(){
  stop();toggle.textContent='Sequence unavailable · retry';
 }
 async function poll(){
  clearTimeout(timer);
  if(!active||pending)return;
  if(panel.isConnected===false){stop();return;}
  const request=revision;
  pending=true;
  try{
   if(!document.hidden){
    const frame=await capture(Date.now()-lastRead<2000?lastKey:undefined);
    if(frame&&request===revision&&active){
     lastKey=frame.key;lastRead=Date.now();
     image.setAttribute('src',frame.url);
     message.textContent='Sequence at playhead · sampled';
    }
   }
  }catch{if(request===revision)unavailable();}
  finally{
   pending=false;
   if(active)timer=setTimeout(poll,request===revision?250:0);
  }
 }
 image.addEventListener('error',()=>{if(active)unavailable();});
 toggle.addEventListener('click',()=>{
  if(active){stop();return;}
  pauseSample();active=true;revision++;
  toggle.setAttribute('aria-pressed','true');toggle.textContent='Back to sample';
  sample.style.display='none';live.style.display='';
  message.textContent='Reading active sequence…';
  return poll();
 });
 return {panel,stop,refresh(){if(active){revision++;lastKey=undefined;void poll();}}};
}
