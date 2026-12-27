import {el} from './components.ts';
import {createMotionSample} from '../preview/previewCard.ts';
import type {StateMotionPreset} from '../domain/presetSchema.ts';

export class MotionPreview {
 private cancel?:()=>void;

 stop() {
  this.cancel?.();
  this.cancel=undefined;
 }

 controls(svg:SVGElement,preset:StateMotionPreset) {
  const button=el('button',{class:'sm-preview',type:'button',title:'Preview transform and opacity'});
  const label=(playing:boolean)=>{
   button.textContent=playing?'■ Stop':'▷ Preview';
   button.setAttribute('aria-label',(playing?'Stop preview of ':'Preview ')+preset.name);
  };
  label(false);
  const slider=el('input',{type:'range',min:'0',max:'100',value:'0','aria-label':'Scrub '+preset.name});
  const controls=el('div',{class:'sm-transport'});
  controls.addEventListener('click',event=>event.stopPropagation());
  let sample:ReturnType<typeof createMotionSample>;
  const show=(fraction:number,endpoint?:0|1)=>{
   if(this.cancel!==stop){
    this.stop();
    this.cancel=stop;
    sample=createMotionSample(preset);
    label(true);
    endpoints.setAttribute('opacity','0');
   }
   const frame=sample(fraction,endpoint);
   motion.setAttribute('transform',frame.transform);
   motion.setAttribute('opacity',String(frame.opacity));
   bar.setAttribute('width',String(120*fraction));
   slider.value=String(Math.round(fraction*100));
  };
  for(const index of [0,1] as const){
   const name=index===0?'A':'B';
   const state=el('button',{text:name,type:'button','aria-label':'Show state '+name+' for '+preset.name});
   state.addEventListener('click',()=>{
    hovering=false;
    clearTimeout(timer);
    show(index,index);
   });
   controls.append(state);
  }
  slider.addEventListener('input',()=>{
   hovering=false;
   clearTimeout(timer);
   show(Number(slider.value)/100);
  });
  controls.append(slider);
  let hovering=false;
  const play=()=>{
   const start=Date.now();
   const tick=()=>{
    const elapsed=Date.now()-start;
    if((elapsed>=1450&&!hovering)||button.isConnected===false||document.hidden){this.stop();return;}
    show(Math.min(1,(hovering?elapsed%1450:elapsed)/1200));
    timer=setTimeout(tick,33);
   };
   tick();
  };
  button.addEventListener('click',event=>{
   event.stopPropagation();
   if(this.cancel===stop){this.stop();return;}
   play();
  });
  svg.addEventListener('mouseenter',()=>{
   if(this.cancel||globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return;
   hovering=true;
   play();
  });
  svg.addEventListener('mouseleave',()=>{
   if(hovering&&this.cancel===stop)this.stop();
  });
  const endpoints=svg.querySelector('.sm-endpoints')!;
  const motion=svg.querySelector('.sm-motion')!;
  const bar=svg.querySelector('.sm-playhead')!;
  let timer:ReturnType<typeof setTimeout>;
  const stop=()=>{
   hovering=false;
   clearTimeout(timer);
   endpoints.setAttribute('opacity','1');
   motion.setAttribute('opacity','0');
   bar.setAttribute('width','0');
   slider.value='0';
   label(false);
  };
  return {button,controls};
 }
}
