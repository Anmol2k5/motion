import {el} from './components.ts';
import {createMotionSample} from '../preview/previewCard.ts';
import {canonicalDefault} from '../domain/parameterValues.ts';
import type {StateMotionPreset} from '../domain/presetSchema.ts';

export class MotionPreview {
 private cancel?:()=>void;

 stop() {
  this.cancel?.();
  this.cancel=undefined;
 }

 controls(svg:SVGElement,preset:StateMotionPreset,tile=false) {
  const button=el('button',{class:'sm-preview',type:'button',title:'Play schematic transform and opacity preview (not Premiere playback)'});
  const label=(playing:boolean)=>{
   button.textContent=playing?'\u25a0 Stop':'\u25b6 Preview';
   button.setAttribute('aria-label',(playing?'Stop preview of ':'Preview ')+preset.name);
   button.setAttribute('aria-pressed',String(playing));
  };
  label(false);
  const read=(key:string)=>{
   const n=preset.parameters[key]??canonicalDefault(key);
   return typeof n==='number'&&Number.isFinite(n)?Math.max(0,n):0;
  };
  // Match createProgressSample's normalized synthetic clip, including delay.
  // Bound the thumbnail wall time so very long presets remain browsable.
  // Display the sample's true time and disclose compression rather than
  // pretending a preview is a host timeline or an exact playback speed.
  const duration=Math.max(1,read('transition.durationSeconds')+read('transition.delaySeconds'));
  const playbackMs=Math.min(4000,Math.max(1000,duration*1000));
  const compressed=Math.abs(playbackMs-duration*1000)>1;
  const seconds=(n:number)=>n.toFixed(n<10?2:1)+'s';
  const slider=el('input',{type:'range',min:'0',max:'100',value:'0','aria-label':'Scrub '+preset.name,title:'Scrub schematic sample time'});
  const controls=el('div',{class:'sm-transport'});
  const readout=el('small',{class:'sm-preview-time',title:'Schematic sample time; '+(compressed?'preview playback is compressed.':'not the selected clip timeline.')});
  const time=(fraction:number,endpoint?:0|1)=>{
   const displayed=endpoint===undefined?seconds(fraction*duration)+' / '+seconds(duration):'State '+(endpoint===0?'A':'B');
   readout.textContent=displayed+(compressed&&endpoint===undefined?' \u00b7 scaled':'');
   slider.setAttribute('aria-valuetext',endpoint===undefined?displayed:displayed+' endpoint');
  };
  time(0);
  for(const event of ['click','keydown']){
   controls.addEventListener(event,e=>e.stopPropagation());
  }
  let sample:ReturnType<typeof createMotionSample>;
  const mask=svg.querySelector('.sm-tile-mask');
  const border=svg.querySelector('.sm-motion .sm-tile-border');
  const still=mask?createMotionSample(preset,true)(0,1).mask:undefined;
  const updateMask=(box:typeof still)=>{
   if(!box||!mask)return;
   for(const key of ['x','y','width','height','rx'] as const){
    mask.setAttribute(key,String(box[key]));
    border?.setAttribute(key,String(box[key]));
   }
   border?.setAttribute('stroke-width',String(box.stroke));
  };
  const stateButtons:HTMLButtonElement[]=[];
  const show=(fraction:number,endpoint?:0|1)=>{
   if(this.cancel!==stop){
    this.stop();
    this.cancel=stop;
    sample=createMotionSample(preset,tile);
    label(true);
    endpoints.setAttribute('opacity','0');
   }
   const frame=sample(fraction,endpoint);
   updateMask(frame.mask);
   motion.setAttribute('transform',frame.transform);
   motion.setAttribute('opacity',String(frame.opacity));
   bar.setAttribute('width',String(120*fraction));
   slider.value=String(Math.round(fraction*100));
   for(const [index,b] of stateButtons.entries())b.setAttribute('aria-pressed',String(endpoint===index));
   time(fraction,endpoint);
  };
  for(const index of [0,1] as const){
   const name=index===0?'A':'B';
   const state=el('button',{text:name,type:'button','aria-label':'Show state '+name+' for '+preset.name,'aria-pressed':'false',title:'Show '+name+' endpoint (not elapsed time)'});
   state.addEventListener('click',()=>{
    hovering=false;
    clearTimeout(timer);
    show(index,index);
   });
   stateButtons.push(state);
   controls.append(state);
  }
  slider.addEventListener('input',()=>{
   hovering=false;
   clearTimeout(timer);
   show(Number(slider.value)/100);
  });
  controls.append(slider,readout);
  let hovering=false;
  const play=()=>{
   const start=Date.now(),cycle=playbackMs+250;
   const tick=()=>{
    const elapsed=Date.now()-start;
    if((elapsed>=cycle&&!hovering)||button.isConnected===false||document.hidden){this.stop();return;}
    show(Math.min(1,(hovering?elapsed%cycle:elapsed)/playbackMs));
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
   updateMask(still);
   endpoints.setAttribute('opacity','1');
   motion.setAttribute('opacity','0');
   bar.setAttribute('width','0');
   slider.value='0';
   for(const b of stateButtons)b.setAttribute('aria-pressed','false');
   time(0);
   label(false);
  };
  return {button,controls};
 }
}
