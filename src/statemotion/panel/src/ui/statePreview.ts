import {el,svgFromString} from './components.ts';
import {createProgressSample} from '../preview/previewCard.ts';
import {canonicalDefault} from '../domain/parameterValues.ts';
import type {ParameterValues} from '../domain/presetSchema.ts';
import {beginCanvasGesture,canvasPatch,stagePoint,type CanvasTool} from '../preview/canvasGesture.ts';

const clamp=(v:number)=>Math.max(0,Math.min(1,v));
export function statePreview(values:ParameterValues,commit:(patch:ParameterValues)=>Promise<void>){
 const svg=svgFromString(`<svg viewBox="0 0 320 180" class="sm-stage" aria-label="Illustrative motion preview">
  <defs><linearGradient id="sm-sky" x2="1" y2="1"><stop stop-color="#4431bc"/><stop offset="1" stop-color="#ee6b9d"/></linearGradient>
  <linearGradient id="sm-paint"><stop class="sm-from" offset="0"/><stop class="sm-to" offset="1"/></linearGradient>
  <clipPath id="sm-mask"><rect class="sm-mask"/></clipPath></defs>
  <g class="sm-subject"><g clip-path="url(#sm-mask)">
   <rect width="320" height="180" fill="url(#sm-sky)"/>
   <circle cx="223" cy="56" r="29" fill="#ffe2a4"/>
   <path d="M0 138 L105 47 L240 180 H0" fill="#8370ed"/>
   <path d="M0 174 L98 99 L154 141 L254 75 L320 126 V180 H0" fill="#282161"/>
  </g><rect class="sm-border" fill="none"/></g><circle class="sm-pivot" r="4" stroke="#ffffff" stroke-width="1.5" fill="#36c5d6" visibility="hidden"/></svg>`);
 const subject=svg.querySelector('.sm-subject')!;
 const border=svg.querySelector('.sm-border')!;
 const mask=svg.querySelector('.sm-mask')!;
 const slider=el('input',{type:'range',min:'0',max:'1000',value:'0','aria-label':'Preview time'});
 const play=el('button',{text:'Play'}),loop=el('button',{text:'Loop','aria-pressed':'false'});
 const buttons=el('div',{class:'sm-playback'},[play,loop]);
 const panel=el('div',{class:'sm-sample'},[el('small',{text:'Motion preview · sample'}),svg,buttons]);
 let progress=createProgressSample({parameters:values});
 let fraction=0,side:0|1|undefined,timer:ReturnType<typeof setTimeout>|undefined;
 let tool:CanvasTool='move',draft:ParameterValues={},cancelDrag:(()=>void)|undefined,disposed=false;
 const read=(id:string)=>draft[id]??values[id]??canonicalDefault(id);
 const point=(id:string)=>{
  const p=read(id);return typeof p==='object'?p:{x:.5,y:.5};
 };
 const states=[el('button',{text:'A'}),el('button',{text:'B'})];
 function draw(){
  const t=side??progress(fraction);
  const mix=(a:number,b:number)=>a+(b-a)*t;
  const scalar=(key:string)=>mix(Number(read(key+'.a')),Number(read(key+'.b')));
  const coord=(key:string,axis:'x'|'y')=>mix(point(key+'.a')[axis],point(key+'.b')[axis])*(axis==='x'?320:180);
  subject.setAttribute('transform',`translate(${coord('transform.position','x')} ${coord('transform.position','y')}) rotate(${scalar('transform.rotation')*180/Math.PI}) scale(${scalar('transform.scaleX')} ${scalar('transform.scaleY')}) translate(${-coord('transform.anchor','x')} ${-coord('transform.anchor','y')})`);
  subject.setAttribute('opacity',String(clamp(scalar('transform.opacity'))));
  const x=320*clamp(scalar('crop.left')),y=180*clamp(scalar('crop.top'));
  const width=Math.max(0,320*(1-clamp(scalar('crop.right')))-x);
  const height=Math.max(0,180*(1-clamp(scalar('crop.bottom')))-y);
  const rx=clamp(scalar('crop.cornerRadius'))*Math.min(width,height)/2;
  for(const rect of [mask,border])for(const [key,n] of Object.entries({x,y,width,height,rx}))rect.setAttribute(key,String(n));
  const enabled=(key:string)=>read(key+(t<.5?'.a':'.b'))===true;
  const color=(key:string)=>{
   const channel=(side:string,index:number)=>parseInt(String(read(key+'.'+side)).slice(index,index+2),16)||0;
   return '#'+[1,3,5].map(i=>Math.round(255*clamp(mix(channel('a',i),channel('b',i))/255)).toString(16).padStart(2,'0')).join('');
  };
  svg.querySelector('.sm-from')!.setAttribute('stop-color',color('stroke.color1'));
  svg.querySelector('.sm-to')!.setAttribute('stop-color',color('stroke.color2'));
  svg.querySelector('#sm-paint')?.setAttribute('gradientTransform',`rotate(${scalar('stroke.gradientAngle')*180/Math.PI} .5 .5)`);
  border.setAttribute('stroke','url(#sm-paint)');
  border.setAttribute('stroke-width',String(enabled('stroke.enabled')?Math.max(0,scalar('stroke.width')/3):0));
  const angle=scalar('shadow.angle'),distance=scalar('shadow.distance')/6;
  const effects=[];
  if(enabled('glow.enabled'))effects.push(`drop-shadow(0 0 ${Math.max(0,scalar('glow.radius')/6)}px rgba(255,255,255,${clamp(scalar('glow.amount'))}))`);
  if(scalar('shadow.opacity')>0)effects.push(`drop-shadow(${distance*Math.cos(angle)}px ${distance*Math.sin(angle)}px ${Math.max(0,scalar('shadow.softness')/6)}px rgba(0,0,0,${clamp(scalar('shadow.opacity'))}))`);
  subject.setAttribute('style','filter:'+(effects.join(' ')||'none'));
  const pivot=svg.querySelector('.sm-pivot');
  pivot?.setAttribute('visibility',side===undefined?'hidden':'visible');
  pivot?.setAttribute('cx',String(coord('transform.position','x')));
  pivot?.setAttribute('cy',String(coord('transform.position','y')));
  slider.value=String(Math.round(1000*fraction));
  states.forEach((b,i)=>b.setAttribute('aria-pressed',String(side===i)));
 }
 function pause(){clearTimeout(timer);timer=undefined;play.textContent='Play';}
 states.forEach((button,index)=>{
  button.addEventListener('click',()=>{cancelGesture();pause();side=index===0?0:1;fraction=side;draw();});
  buttons.append(button);
 });
 buttons.append(slider);
 const toolRow=el('div',{class:'sm-canvas-tools','aria-label':'Canvas edit mode'});
 for(const [mode,label] of [['move','Move'],['scale','Scale'],['rotate','Rotate'],['anchor','Anchor']] as const){
  const button=el('button',{text:label,type:'button','data-canvas-tool':mode,'aria-pressed':String(mode===tool)});
  button.addEventListener('click',()=>{cancelGesture();tool=mode;
   for(const other of toolRow.querySelectorAll('button'))other.setAttribute('aria-pressed',String(other===button));
  });toolRow.append(button);
 }
 panel.append(toolRow);
 slider.addEventListener('input',()=>{cancelGesture();pause();side=undefined;fraction=Number(slider.value)/1000;draw();});
 loop.addEventListener('click',()=>loop.setAttribute('aria-pressed',String(loop.getAttribute('aria-pressed')!=='true')));
 play.addEventListener('click',()=>{
  if(timer!==undefined){pause();return;}
  cancelGesture();side=undefined;
  const duration=1000*Math.max(1,Number(read('transition.durationSeconds'))+Number(read('transition.delaySeconds')));
  const start=Date.now()-(fraction===1?0:fraction*duration);
  play.textContent='Pause';
  const tick=()=>{
   if(panel.isConnected===false){pause();return;}
   const elapsed=(Date.now()-start)/duration;
   fraction=loop.getAttribute('aria-pressed')==='true'?elapsed%1:Math.min(1,elapsed);
   draw();
   if(fraction===1)pause();else timer=setTimeout(tick,33);
  };
  tick();
 });
 function cancelGesture(){
  cancelDrag?.();cancelDrag=undefined;draft={};draw();
 }
 svg.addEventListener('mousedown',event=>{
  if(side===undefined||play.disabled||disposed||event.button>0)return;
  cancelGesture();pause();event.preventDefault();
  const rect=svg.getBoundingClientRect();
  const origin=stagePoint(rect,{x:event.clientX,y:event.clientY});
  const selectedSide=side;
  const gesture=origin&&beginCanvasGesture(values,selectedSide===0?'a':'b',tool,origin);
  if(!gesture)return;
  const geometryMatches=()=>{
   const fresh=svg.getBoundingClientRect();
   return fresh.left===rect.left&&fresh.top===rect.top&&fresh.width===rect.width&&fresh.height===rect.height;
  };
  const active=()=>!disposed&&panel.isConnected!==false&&!play.disabled&&side===selectedSide&&geometryMatches();
  const remove=()=>{
   document.removeEventListener('mousemove',move);document.removeEventListener('mouseup',release);
   document.removeEventListener('keydown',key);
   globalThis.removeEventListener?.('blur',cancelGesture);
  };
  const move=(e:MouseEvent)=>{
   if(!active()){cancelGesture();return;}
   const p=stagePoint(rect,{x:e.clientX,y:e.clientY});
   draft=p?canvasPatch(gesture,p)??{}:{};draw();
  };
  const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();cancelGesture();}};
  const release=async(e:MouseEvent)=>{
   const okay=active()&&!(e.button>0);
   const p=okay?stagePoint(rect,{x:e.clientX,y:e.clientY}):null;
   const patch=p?canvasPatch(gesture,p):null;
   cancelGesture();
   if(patch&&Object.keys(patch).length)await commit(patch);
  };
  cancelDrag=remove;
  document.addEventListener('mousemove',move);document.addEventListener('mouseup',release);
  document.addEventListener('keydown',key);
  globalThis.addEventListener?.('blur',cancelGesture);
 });
 draw();
 return {panel,refresh(){cancelGesture();progress=createProgressSample({parameters:values});draw();},pause,cancelGesture,dispose(){disposed=true;cancelGesture();pause();}};
}
