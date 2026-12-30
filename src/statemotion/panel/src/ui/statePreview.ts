import {el,svgFromString} from './components.ts';
import {createProgressSample} from '../preview/previewCard.ts';
import {canonicalDefault} from '../domain/parameterValues.ts';
import type {ParameterValues} from '../domain/presetSchema.ts';
import {beginCanvasGesture,canvasPatch,stagePoint,type CanvasTool} from '../preview/canvasGesture.ts';

const clamp=(v:number)=>Math.max(0,Math.min(1,v));
let sceneSerial=0;
const tools:[CanvasTool,string][]=[['move','Move'],['scale','Scale'],['rotate','Rotate'],['anchor','Anchor']];
const hints:Record<CanvasTool,string>={
 move:'Drag to move.',
 scale:'Drag the square toward or away from the pivot.',
 rotate:'Drag the round handle around the pivot.',
 anchor:'Drag the pivot without moving the artwork.',
};

const shortcuts='Arrow keys adjust. Alt for fine steps, Shift for larger steps.';

// Each canvas gets private SVG resource IDs. Endpoint thumbnails never share a
// clipping mask or gradient with the main stage or another Inspector instance.
function createScene(main:boolean,label:string,w=320,h=180){
 const artScale=Math.min(w/150,h/180);
 const id='sm-scene-'+(++sceneSerial);
 const svg=svgFromString(`<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet" class="${main?'sm-stage':'sm-state-thumb'}" role="img" aria-label="${label}" ${main?'tabindex="0"':'aria-hidden="true"'}>
  <defs><linearGradient id="${id}-sky" x2="0" y2="1"><stop stop-color="#481080"/><stop offset="1" stop-color="#c448cf"/></linearGradient>
  <linearGradient class="sm-paint" id="${id}-paint"><stop class="sm-from" offset="0"/><stop class="sm-to" offset="1"/></linearGradient>
  <clipPath id="${id}-mask"><rect class="sm-mask"/></clipPath></defs>
  <g class="sm-subject"><g clip-path="url(#${id}-mask)">
   <rect width="${w}" height="${h}" fill="url(#${id}-sky)"/>
   <g transform="translate(${w/2} ${h}) scale(${artScale}) translate(-160 -180)">
   <circle cx="160" cy="67" r="33" fill="#fff7ff"/>
   <path d="M99 180V164a61 61 0 0 1 122 0V180Z" fill="#fff7ff"/>
  </g></g><rect class="sm-border" fill="none"/></g>
  ${main?`<g class="sm-guides" pointer-events="none" visibility="hidden">
   <line class="sm-endpoint-path" stroke="#cecad9" stroke-width="1.2" stroke-dasharray="4 3" opacity=".8"/>
   <circle class="sm-guide-a" r="6" fill="#6847bf" stroke="#eee7ff" stroke-width="1.5"/>
   <circle class="sm-guide-b" r="6" fill="#056b71" stroke="#d2fffc" stroke-width="1.5"/>
   <g class="sm-guide-outline">
    <rect class="sm-outline" fill="none" stroke="#d8d1ed" stroke-width="1.4" vector-effect="non-scaling-stroke"/>
   </g>
   <g class="sm-handle">
    <line class="sm-handle-arm" stroke="#fff" stroke-width="1.5"/>
    <rect class="sm-grip" width="12" height="12" fill="#352766" stroke="#fff" stroke-width="2"/>
   </g>
   <circle class="sm-pivot" r="4" stroke="#fff" stroke-width="1.5" fill="#36c5d6"/>
  </g>`:''}</svg>`);
 return {svg,subject:svg.querySelector('.sm-subject')!,border:svg.querySelector('.sm-border')!,mask:svg.querySelector('.sm-mask')!,paint:svg.querySelector('.sm-paint')!,from:svg.querySelector('.sm-from')!,to:svg.querySelector('.sm-to')!,paintId:id+'-paint'};
}

export function statePreview(values:ParameterValues,commit?:(patch:ParameterValues)=>Promise<void>,size?:{width:number;height:number}){
 const unit=!commit&&size?320/Math.max(size.width,size.height):1/6;
 const w=!commit&&size?size.width*unit:320,h=!commit&&size?size.height*unit:180;
 const scene=createScene(true,'Illustrative motion editing canvas',w,h),svg=scene.svg;
 const endpointScenes=commit?[createScene(false,'Illustrative State A'),createScene(false,'Illustrative State B')]:[];
 const slider=el('input',{type:'range',min:'0',max:'1000',value:'0','aria-label':'Preview time'});
 const play=el('button',{text:commit?'Play':'▸',type:'button'}),loop=el('button',{text:commit?'Loop':'↻',type:'button','aria-pressed':'false'});
 play.setAttribute('aria-label','Play');loop.setAttribute('aria-label','Loop');
 play.title='Play';loop.title='Loop';
 const time=el('small',{class:'sm-preview-time',text:'0.00 s'});
 const transport=el('div',{class:'sm-playback-transport'},[play,loop,slider,time]);
 const readouts=[el('small',{class:'sm-endpoint-readout'}),el('small',{class:'sm-endpoint-readout'})];
 const states=endpointScenes.map((s,i)=>el('button',{
  class:'sm-state-btn',type:'button','data-endpoint':i===0?'A':'B',
  'aria-label':'Edit State '+(i===0?'A':'B'),'aria-pressed':'false',
 },[el('strong',{class:'sm-endpoint-title',text:i===0?'State A':'State B'}),s.svg,readouts[i]]));
 const endpoints=el('div',{class:'sm-state-pair sm-endpoints','aria-label':'Animation endpoints'},states);
 const buttons=el('div',{class:'sm-playback'},commit?[transport,endpoints]:[transport]);
 const mode=el('small',{class:'sm-preview-mode sm-status-chip',text:'Preview'});
 const header=el('div',{class:'sm-preview-head'},[el('strong',{text:'Motion canvas'}),mode]);
 const toolRow=el('div',{class:'sm-canvas-tools','aria-label':'Canvas edit mode'});
 const guidesButton=el('button',{class:'sm-guide-toggle',type:'button',text:'Guides','aria-label':'Show endpoint guides','aria-pressed':'true'});
 const status=el('small',{class:'sm-canvas-status',text:'Select State A or B to edit.'});
 const stage=el('div',{class:'sm-stage-wrap'},[svg]);
 if(!commit&&size){
  svg.style.aspectRatio=w+' / '+h;
  svg.setAttribute('aria-label','Motion preview '+size.width+' × '+size.height);
 }
 const panel=el('div',{class:'sm-sample'},commit
  ?[header,el('small',{text:'Illustrative artwork - not actual clip pixels'}),stage,buttons,toolRow,status]
  :[stage,buttons]);
 if(!commit)svg.setAttribute('tabindex','-1');
 let progress=createProgressSample({parameters:values});
 let fraction=0,side:0|1|undefined,timer:ReturnType<typeof setTimeout>|undefined;
 let tool:CanvasTool='move',draft:ParameterValues={},cancelDrag:(()=>void)|undefined,disposed=false,showGuides=true;
 const canInteract=()=>!disposed&&panel.isConnected!==false&&panel.style.display!=='none'&&!play.disabled;
 const read=(id:string)=>draft[id]??values[id]??canonicalDefault(id);
 const point=(id:string)=>{
  const p=read(id);return typeof p==='object'?p:{x:.5,y:.5};
 };
 const durationSeconds=()=>Math.max(1,Number(read('transition.durationSeconds'))+Number(read('transition.delaySeconds')));
 const setAttrs=(node:Element,attrs:Record<string,number|string>)=>{
  for(const [key,value] of Object.entries(attrs))node.setAttribute(key,String(value));
 };
 function drawScene(target:ReturnType<typeof createScene>,t:number){
  const mix=(a:number,b:number)=>a+(b-a)*t;
  const scalar=(key:string)=>mix(Number(read(key+'.a')),Number(read(key+'.b')));
  const coord=(key:string,axis:'x'|'y')=>mix(point(key+'.a')[axis],point(key+'.b')[axis])*(axis==='x'?w:h);
  const transform=`translate(${coord('transform.position','x')} ${coord('transform.position','y')}) rotate(${scalar('transform.rotation')*180/Math.PI}) scale(${scalar('transform.scaleX')} ${scalar('transform.scaleY')}) translate(${-coord('transform.anchor','x')} ${-coord('transform.anchor','y')})`;
  target.subject.setAttribute('transform',transform);
  target.subject.setAttribute('opacity',String(clamp(scalar('transform.opacity'))));
  const x=w*clamp(scalar('crop.left')),y=h*clamp(scalar('crop.top'));
  const width=Math.max(0,w*(1-clamp(scalar('crop.right')))-x);
  const height=Math.max(0,h*(1-clamp(scalar('crop.bottom')))-y);
  const rx=clamp(scalar('crop.cornerRadius'))*Math.min(width,height)/2;
  for(const rect of [target.mask,target.border])setAttrs(rect,{x,y,width,height,rx});
  const enabled=(key:string)=>read(key+(t<.5?'.a':'.b'))===true;
  const color=(key:string)=>{
   const channel=(side:string,index:number)=>parseInt(String(read(key+'.'+side)).slice(index,index+2),16)||0;
   return '#'+[1,3,5].map(i=>Math.round(255*clamp(mix(channel('a',i),channel('b',i))/255)).toString(16).padStart(2,'0')).join('');
  };
  target.from.setAttribute('stop-color',color('stroke.color1'));
  target.to.setAttribute('stop-color',color('stroke.color2'));
  const phase=Number(read('stroke.gradientCycleSpeed'))*fraction*durationSeconds();
  target.paint.setAttribute('spreadMethod',phase?'repeat':'pad');
  target.paint.setAttribute('gradientTransform',`rotate(${scalar('stroke.gradientAngle')*180/Math.PI} .5 .5) translate(${-(phase%1)} 0)`);
  target.border.setAttribute('stroke','url(#'+target.paintId+')');
  target.border.setAttribute('stroke-width',String(enabled('stroke.enabled')?Math.max(0,scalar('stroke.width')*2*unit):0));
  const angle=scalar('shadow.angle'),distance=scalar('shadow.distance')*unit;
  const effects=[];
  if(enabled('glow.enabled'))effects.push(`drop-shadow(0 0 ${Math.max(0,scalar('glow.radius')*unit)}px rgba(255,255,255,${clamp(scalar('glow.amount'))}))`);
  if(scalar('shadow.opacity')>0)effects.push(`drop-shadow(${distance*Math.cos(angle)}px ${distance*Math.sin(angle)}px ${Math.max(0,scalar('shadow.softness')*unit)}px rgba(0,0,0,${clamp(scalar('shadow.opacity'))}))`);
  target.subject.setAttribute('style','filter:'+(effects.join(' ')||'none'));
  return {transform,x,y,width,height,rx,pivotX:coord('transform.position','x'),pivotY:coord('transform.position','y')};
 }
 function drawEndpoints(){
  for(const [i,endpoint] of ['a','b'].entries()){
   drawScene(endpointScenes[i],i);
   const sx=Math.round(Number(read('transform.scaleX.'+endpoint))*100),sy=Math.round(Number(read('transform.scaleY.'+endpoint))*100);
   const alpha=Math.round(clamp(Number(read('transform.opacity.'+endpoint)))*100),p=point('transform.position.'+endpoint);
   readouts[i].textContent=(sx===sy?sx+'% scale':sx+'/'+sy+'%')+' | '+alpha+'% opacity';
   states[i].setAttribute('title','State '+endpoint.toUpperCase()+': position '+Math.round(p.x*100)+'%, '+Math.round(p.y*100)+'%; click to edit.');
  }
 }
 let grip:{x:number,y:number}|undefined;
 function draw(updateEndpoints=true){
  const t=side??progress(fraction);
  const geometry=drawScene(scene,t);
  const pA=point('transform.position.a'),pB=point('transform.position.b');
  const guideVisibility=side!==undefined&&showGuides?'visible':'hidden';
  // Guide overlays do not inherit subject opacity. An invisible exit endpoint
  // still has an editable bounding rectangle and pivot; playback remains clean.
  setAttrs(svg.querySelector('.sm-guides')!,{visibility:guideVisibility});
  setAttrs(svg.querySelector('.sm-endpoint-path')!,{x1:pA.x*320,y1:pA.y*180,x2:pB.x*320,y2:pB.y*180});
  setAttrs(svg.querySelector('.sm-guide-a')!,{cx:pA.x*320,cy:pA.y*180});
  setAttrs(svg.querySelector('.sm-guide-b')!,{cx:pB.x*320,cy:pB.y*180});
  setAttrs(svg.querySelector('.sm-guide-outline')!,{transform:geometry.transform});
  setAttrs(svg.querySelector('.sm-outline')!,{x:geometry.x,y:geometry.y,width:geometry.width,height:geometry.height,rx:geometry.rx});
  setAttrs(svg.querySelector('.sm-pivot')!,{cx:geometry.pivotX,cy:geometry.pivotY,visibility:guideVisibility});
  const radial=tool==='rotate'||tool==='scale';
  setAttrs(svg.querySelector('.sm-handle')!,{visibility:radial?guideVisibility:'hidden'});
  if(radial&&guideVisibility==='visible'){
   const x=geometry.pivotX,y=geometry.pivotY;
   // Keep a reachable grip even for states outside the frame.
   const end=grip??{x:Math.min(308,Math.max(12,x+(x>160?-54:54))),y:Math.min(168,Math.max(12,y+(y>90?-36:36)))};
   setAttrs(svg.querySelector('.sm-handle-arm')!,{x1:x,y1:y,x2:end.x,y2:end.y});
   setAttrs(svg.querySelector('.sm-grip')!,{x:end.x-6,y:end.y-6,rx:tool==='rotate'?6:1});
  }
  slider.value=String(Math.round(1000*fraction));
  time.textContent=(side===undefined?(fraction*durationSeconds()).toFixed(2)+' s / '+durationSeconds().toFixed(2)+' s':'Endpoint '+(side===0?'A':'B'));
  panel.setAttribute('data-editing',String(side!==undefined));
  mode.textContent=side===undefined?'Preview':'Editing State '+(side===0?'A':'B');
  svg.setAttribute('data-stage-mode',side===undefined?'preview':side===0?'A':'B');
  svg.setAttribute('data-stage-tool',tool);
  let hint='Select State A or B to edit.';
  if(side!==undefined){
   const suffix=side===0?'.a':'.b';
   const percent=(v:number)=>(v*100).toFixed(2)+'%';
   const p=point('transform.'+(tool==='anchor'?'anchor':'position')+suffix);
   const value=tool==='rotate'?(Number(read('transform.rotation'+suffix))*180/Math.PI).toFixed(1)+'°':
    tool==='scale'?percent(Number(read('transform.scaleX'+suffix)))+' × '+percent(Number(read('transform.scaleY'+suffix))):
    percent(p.x)+', '+percent(p.y);
   hint=value+' · '+(radial&&!showGuides?'Drag on the canvas.':hints[tool])+' '+shortcuts;
  }
  status.textContent=hint;
  svg.setAttribute('aria-label',!commit?'Illustrative animation preview':'Illustrative motion editing canvas. '+mode.textContent+'. '+tool+'. '+hint);
  states.forEach((b,i)=>b.setAttribute('aria-pressed',String(side===i)));
  if(commit&&updateEndpoints)drawEndpoints();
 }
 function pause(){clearTimeout(timer);timer=undefined;play.textContent=commit?'Play':'▸';play.setAttribute('aria-label','Play');play.title='Play';}
 states.forEach((button,index)=>button.addEventListener('click',()=>{
  if(!canInteract())return;
  cancelGesture();pause();side=index===0?0:1;fraction=side;draw(false);
 }));
 for(const [mode,label] of tools){
  const button=el('button',{text:label,title:hints[mode]+' '+shortcuts,type:'button','data-canvas-tool':mode,'aria-pressed':String(mode===tool)});
  button.addEventListener('click',()=>{if(!canInteract())return;cancelGesture();tool=mode;
   for(const other of toolRow.querySelectorAll('[data-canvas-tool]'))other.setAttribute('aria-pressed',String(other===button));
   draw(false);
  });toolRow.append(button);
 }
 guidesButton.addEventListener('click',()=>{
  if(!canInteract())return;
  showGuides=!showGuides;guidesButton.setAttribute('aria-pressed',String(showGuides));draw(false);
 });
 toolRow.append(guidesButton);
 slider.addEventListener('input',()=>{if(!canInteract())return;const next=Number(slider.value)/1000;cancelGesture();pause();side=undefined;fraction=next;draw(false);});
 loop.addEventListener('click',()=>loop.setAttribute('aria-pressed',String(loop.getAttribute('aria-pressed')!=='true')));
 play.addEventListener('click',()=>{
  if(timer!==undefined){pause();return;}
  if(!canInteract())return;
  cancelGesture();side=undefined;
  const duration=1000*durationSeconds();
  const start=Date.now()-(fraction===1?0:fraction*duration);
  play.textContent=commit?'Pause':'Ⅱ';play.setAttribute('aria-label','Pause');play.title='Pause';
  const tick=()=>{
   if(disposed||panel.isConnected===false||panel.style.display==='none'){pause();return;}
   const elapsed=(Date.now()-start)/duration;
   fraction=loop.getAttribute('aria-pressed')==='true'?elapsed%1:Math.min(1,elapsed);
   draw(false);
   if(fraction===1)pause();else timer=setTimeout(tick,33);
  };
  tick();
 });
 function cancelGesture(){
  cancelDrag?.();cancelDrag=undefined;grip=undefined;draft={};draw();
 }
 svg.addEventListener('keydown',async(event)=>{
  const e=event as KeyboardEvent;
  if(side===undefined||!canInteract()||cancelDrag||e.repeat||e.ctrlKey||e.metaKey)return;
  const directions:Record<string,[number,number]>={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
  const direction=directions[e.key];if(!direction)return;
  e.preventDefault();
  const step=e.altKey?.1:e.shiftKey?10:1;
  const delta=(direction[0]-direction[1])*step;
  const endpoint=side===0?'a':'b';
  const pivot=point('transform.position.'+endpoint);
  // One reference radius lets keyboard edits share the same validation,
  // aspect ratio and anchor compensation as mouse gestures.
  const x=pivot.x*320,y=pivot.y*180,origin={x:x+100,y};
  const angle=delta*Math.PI/180;
  const destination=tool==='rotate'?{x:x+100*Math.cos(angle),y:y+100*Math.sin(angle)}:
   tool==='scale'?{x:origin.x+delta,y}:{x:origin.x+direction[0]*step,y:y+direction[1]*step};
  const gesture=beginCanvasGesture(values,endpoint,tool,origin);
  const patch=gesture&&canvasPatch(gesture,destination);
  if(patch&&Object.keys(patch).length){pause();await commit?.(patch);}
 });
 svg.addEventListener('mousedown',event=>{
  if(side===undefined||!canInteract()||event.button>0)return;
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
  const active=()=>canInteract()&&side===selectedSide&&geometryMatches();
  const remove=()=>{
   document.removeEventListener('mousemove',move);document.removeEventListener('mouseup',release);
   document.removeEventListener('keydown',key);
   globalThis.removeEventListener?.('blur',cancelGesture);
  };
  const move=(e:MouseEvent)=>{
   if(!active()){cancelGesture();return;}
   const p=stagePoint(rect,{x:e.clientX,y:e.clientY});
   grip=p??undefined;
   draft=p?canvasPatch(gesture,p)??{}:{};draw();
  };
  const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();cancelGesture();}};
  const release=async(e:MouseEvent)=>{
   const okay=active()&&!(e.button>0);
   const p=okay?stagePoint(rect,{x:e.clientX,y:e.clientY}):null;
   const patch=p?canvasPatch(gesture,p):null;
   cancelGesture();
   if(patch&&Object.keys(patch).length)await commit?.(patch);
  };
  cancelDrag=remove;
  document.addEventListener('mousemove',move);document.addEventListener('mouseup',release);
  document.addEventListener('keydown',key);
  globalThis.addEventListener?.('blur',cancelGesture);
 });
 draw();
 return {panel,refresh(){cancelGesture();progress=createProgressSample({parameters:values});draw(false);},pause,cancelGesture,dispose(){disposed=true;cancelGesture();pause();}};
}
