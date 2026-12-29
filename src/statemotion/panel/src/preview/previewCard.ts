// Original explanatory endpoint previews in canonical units.
import {evaluateProgress} from "../../../progress/progressEngine.ts";
import {canonicalDefault} from '../domain/parameterValues.ts';
import {ProgressMode} from '../../../../../shared/generated/parameterIds.ts';
import type {StateMotionPreset} from '../domain/presetSchema.ts';
function number(p:Pick<StateMotionPreset,"parameters">,id:string):number{const value=p.parameters[id]??canonicalDefault(id);return typeof value==='number'&&Number.isFinite(value)?value:0;}
function position(p:Pick<StateMotionPreset,"parameters">,state:'a'|'b'):{x:number;y:number}{const value=p.parameters['transform.position.'+state];return value&&typeof value==='object'?value:{x:.5,y:.5};}
const anchor=(p:Pick<StateMotionPreset,'parameters'>,state:'a'|'b')=>{
 const value=p.parameters['transform.anchor.'+state];return value&&typeof value==='object'?value:{x:.5,y:.5};
};
const rounded=(value:number)=>Number(value.toFixed(6));
const shift=(x:number,y:number)=>x!==0||y!==0?' translate('+rounded(x)+' '+rounded(y)+')':'';
type State='a'|'b';
type PresetParameters=Pick<StateMotionPreset,'parameters'>;
type Endpoint=ReturnType<typeof endpoint>;
const clampOpacity=(value:number)=>Math.min(1,Math.max(0,value));
const distinct=(a:number,b:number)=>Math.abs(a-b)>1e-6;
function endpoint(p:PresetParameters,state:State){
 const point=position(p,state),pivot=anchor(p,state),sx=number(p,'transform.scaleX.'+state),sy=number(p,'transform.scaleY.'+state);
 const rotation=rounded(number(p,'transform.rotation.'+state)*180/Math.PI);
 const width=34*Math.abs(sx),height=34*Math.abs(sy);
 const x=rounded(60+(point.x-.5)*60),y=rounded(45+(point.y-.5)*45);
 const flip=(sx<0||sy<0)?' scale('+(sx<0?-1:1)+' '+(sy<0?-1:1)+')':'';
 const transform='translate('+x+' '+y+') rotate('+rotation+')'+flip+shift((.5-pivot.x)*width,(.5-pivot.y)*height);
 return {state,x,y,sx,sy,width,height,rotation,pivot,transform,alpha:clampOpacity(number(p,'transform.opacity.'+state))};
}
function compareGeometry(a:Endpoint,b:Endpoint){
 return distinct(a.x,b.x)||distinct(a.y,b.y)||distinct(a.sx,b.sx)||distinct(a.sy,b.sy)||distinct(a.rotation,b.rotation)||distinct(a.pivot.x,b.pivot.x)||distinct(a.pivot.y,b.pivot.y);
}
function traversal(p:PresetParameters){
 const a=endpoint(p,'a'),b=endpoint(p,'b'),mode=number(p,'transition.mode');
 const reversed=mode===ProgressMode.BToA||mode===ProgressMode.BToAToB;
 const repeat=mode===ProgressMode.AToBToA||mode===ProgressMode.BToAToB;
 const automatic=mode===ProgressMode.AToB||mode===ProgressMode.BToA||repeat;
 return {a,b,from:reversed?b:a,to:reversed?a:b,repeat,automatic};
}
const direction=(dx:number,dy:number)=>{
 const horizontal=Math.abs(dx)>1e-6?(dx>0?'right':'left'):'';
 const vertical=Math.abs(dy)>1e-6?(dy>0?'down':'up'):'';
 return [vertical,horizontal].filter(Boolean).join('-');
};
export function describePresetMotion(p:PresetParameters):string{
 const {from,to,automatic,repeat}=traversal(p),parts:string[]=[];
 const heading=direction(to.x-from.x,to.y-from.y);
 if(heading)parts.push('position '+heading);
 if(distinct(from.sx,to.sx)||distinct(from.sy,to.sy))parts.push('scale '+from.sx.toFixed(2)+'x/'+from.sy.toFixed(2)+'x to '+to.sx.toFixed(2)+'x/'+to.sy.toFixed(2)+'x');
 if(distinct(from.rotation,to.rotation))parts.push('rotate '+rounded(to.rotation-from.rotation)+' degrees');
 if(distinct(from.alpha,to.alpha))parts.push('opacity '+rounded(from.alpha*100)+'% to '+rounded(to.alpha*100)+'%');
 if(!parts.length)return 'no transform or opacity difference';
 return (!automatic?'state A/B: ':'')+parts.join(', ')+(repeat?', return motion':'');
}
function emblem(width:number,height:number){
 const shape='<rect x="'+(-width/2)+'" y="'+(-height/2)+'" width="'+width+'" height="'+height+'" rx="'+(width*.23)+'" fill="#241945" stroke="#593a96"/>';
 return shape+'<g transform="scale('+(width/34)+' '+(height/34)+')">'+
  '<path d="M-9 -6 L-3 0 L-9 6" stroke="#b38aff" stroke-width="5" stroke-linejoin="round" stroke-linecap="round" fill="none"/>'+
  '<path d="M1 -6 L7 0 L1 6" stroke="#59e0d4" stroke-width="5" stroke-linejoin="round" stroke-linecap="round" fill="none"/></g>';
}
function visibleEndpoint(e:Endpoint){
 return '<g class="sm-schematic-state-'+e.state+'" transform="'+e.transform+'" opacity="'+e.alpha.toFixed(2)+'">'+emblem(e.width,e.height)+'</g>';
}
// Geometry remains visible as an explicitly schematic outline even when the
// actual state is transparent. The solid artwork above uses the real alpha.
function outline(e:Endpoint,changed:boolean){
 const w=Math.max(2,e.width),h=Math.max(2,e.height),ghost=e.alpha<.12;
 const color=e.state==='a'?'#b8a5f0':'#70d4cd',dashes=ghost||e.state==='a'?' stroke-dasharray="2.4 1.7"':'';
 if(!changed&&!ghost)return '';
 return '<g class="sm-state-outline sm-state-outline-'+e.state+'" data-opacity="'+e.alpha+'" data-hidden="'+String(ghost)+'" transform="'+e.transform+'" opacity="'+(ghost?'0.95':'0.7')+'">'+
 '<rect x="'+rounded(-w/2)+'" y="'+rounded(-h/2)+'" width="'+rounded(w)+'" height="'+rounded(h)+'" rx="'+rounded(Math.min(w,h)*.08)+'" fill="none" stroke="'+color+'" stroke-width="1.15"'+dashes+'/></g>';
}
function pathPoint(x:number,y:number){return rounded(x)+' '+rounded(y);}
function head(x:number,y:number,ux:number,uy:number,size:number){
 return 'M'+pathPoint(x-ux*size-uy*size*.56,y-uy*size+ux*size*.56)+'L'+pathPoint(x,y)+'L'+pathPoint(x-ux*size+uy*size*.56,y-uy*size-ux*size*.56);
}
// Clip the direction segment to a margin within the visible schematic. The
// actual source/destination outlines retain their unmodified geometry.
function clippedSegment(a:Endpoint,b:Endpoint){
 const dx=b.x-a.x,dy=b.y-a.y;let lo=0,hi=1;
 for(const [p,q] of [[-dx,a.x-5],[dx,115-a.x],[-dy,a.y-16],[dy,74-a.y]]){
  if(Math.abs(p)<1e-9){if(q<0)return;continue;}
  const ratio=q/p;
  if(p<0)lo=Math.max(lo,ratio);else hi=Math.min(hi,ratio);
 }
 if(lo>hi)return;
 return {x1:a.x+dx*lo,y1:a.y+dy*lo,x2:a.x+dx*hi,y2:a.y+dy*hi};
}
function travelLine(from:Endpoint,to:Endpoint,repeat:boolean){
 const dx=to.x-from.x,dy=to.y-from.y,d=Math.hypot(dx,dy),clip=clippedSegment(from,to);
 if(d<.01||!clip)return '';
 const {x1,y1,x2,y2}=clip,ux=dx/d,uy=dy/d,visibleDistance=Math.hypot(x2-x1,y2-y1);
 const point=(t:number)=>({x:x1+(x2-x1)*t,y:y1+(y2-y1)*t});
 const end=point(.76),start=point(.24);
 const arrows=visibleDistance>=12?head(end.x,end.y,ux,uy,4)+(repeat?head(start.x,start.y,-ux,-uy,4):''):'';
 return '<g class="sm-travel-line" fill="none" stroke="#89ded8" stroke-opacity=".85" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round">'+
 '<path stroke-dasharray="2 1.6" d="M'+pathPoint(x1,y1)+'L'+pathPoint(x2,y2)+'"/>'+(arrows?'<path d="'+arrows+'"/>':'')+'</g>';
}
const cueBackground=(x:number,y:number,w:number,h:number)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="3" fill="#15151b" fill-opacity=".88" stroke="#4a4657" stroke-width=".6"/>';
function directionCue(from:Endpoint,to:Endpoint,repeat:boolean){
 const dx=to.x-from.x,dy=to.y-from.y,d=Math.hypot(dx,dy);
 if(d<.01)return '';
 const ux=dx/d,uy=dy/d,x1=106-ux*5.5,y1=24-uy*5.5,x2=106+ux*5.5,y2=24+uy*5.5;
 return '<g class="sm-direction-cue" data-direction="'+direction(dx,dy)+'" data-repeat="'+String(repeat)+'">'+cueBackground(96,15,20,18)+
 '<path fill="none" stroke="#91e8dd" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" d="M'+pathPoint(x1,y1)+'L'+pathPoint(x2,y2)+head(x2,y2,ux,uy,4)+(repeat?head(x1,y1,-ux,-uy,4):'')+'"/></g>';
}
function opacityCue(from:Endpoint,to:Endpoint,repeat:boolean){
 if(!distinct(from.alpha,to.alpha))return '';
 const kind=to.alpha<from.alpha?'fade-out':'fade-in';
 return '<g class="sm-opacity-cue" data-direction="'+kind+'" data-from="'+from.alpha+'" data-to="'+to.alpha+'">'+cueBackground(4,59,31,15)+
 '<rect x="7" y="62" width="9" height="9" rx="1.3" fill="#bca7fa" fill-opacity="'+from.alpha+'" stroke="#bca7fa" stroke-width=".85"/>'+
 '<rect x="23" y="62" width="9" height="9" rx="1.3" fill="#82ddd4" fill-opacity="'+to.alpha+'" stroke="#82ddd4" stroke-width=".85"/>'+
 '<path d="M18 66.5h3l-1.5-1.5m1.5 1.5-1.5 1.5'+(repeat?' M18 66.5l1.5-1.5m-1.5 1.5 1.5 1.5':'')+'" stroke="#d8d4e4" fill="none" stroke-width=".8" stroke-linecap="round"/></g>';
}
function scaleCue(from:Endpoint,to:Endpoint){
 if(!distinct(from.sx,to.sx)&&!distinct(from.sy,to.sy))return '';
 const before=from.width*from.height,after=to.width*to.height;
 const direction=distinct(before,after)?after>before?'grow':'shrink':'reshape';
 const spread=direction==='grow'?'M10 24v-5h5m5 10h5v-5':direction==='shrink'?'M10 19h5v5m10 5h-5v-5':'M10 19v10m15-10v10M10 24h15';
 return '<g class="sm-scale-cue" data-direction="'+direction+'" data-from="'+from.sx+','+from.sy+'" data-to="'+to.sx+','+to.sy+'">'+cueBackground(5,15,25,18)+
 '<rect x="14" y="21" width="7" height="6" rx=".5" stroke="#bfaff1" fill="none" stroke-width=".85"/>'+
 '<path d="'+spread+'" fill="none" stroke="#bfaff1" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/></g>';
}
function rotationCue(from:Endpoint,to:Endpoint){
 const delta=rounded(to.rotation-from.rotation);
 if(!distinct(delta,0))return '';
 const mirror=delta<0?' transform="translate(212 0) scale(-1 1)"':'';
 return '<g class="sm-rotation-cue" data-delta-degrees="'+delta+'">'+cueBackground(96,58,20,16)+
 '<path'+mirror+' d="M101 63a6 6 0 1 1 5 7m0 0 3-3m-3 3 4 1" fill="none" stroke="#e1bda7" stroke-width="1.15" stroke-linejoin="round" stroke-linecap="round"/></g>';
}
export function renderPreviewSvg(p:StateMotionPreset):string{
 const {a,b,from,to,automatic,repeat}=traversal(p),changed=compareGeometry(a,b);
 const checkerId='sm-check-'+(p.presetId??p.name).replace(/[^a-zA-Z0-9_-]/g,'-');
 const labels=escapeXml(p.name)+': schematic '+escapeXml(describePresetMotion(p));
 // Draw actual opacity first, semantic outlines second, and direction cues
 // last. Everything inside sm-endpoints is hidden by the existing playback.
 const staticArt=visibleEndpoint(from)+visibleEndpoint(to)+outline(a,changed)+outline(b,changed)+
  (automatic?travelLine(from,to,repeat)+directionCue(from,to,repeat)+
   opacityCue(from,to,repeat)+scaleCue(from,to)+rotationCue(from,to):'');
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 11.25 120 67.5" role="img" aria-label="'+labels+'">'+
 '<defs><pattern id="'+checkerId+'" patternUnits="userSpaceOnUse" width="10" height="10"><rect width="10" height="10" fill="#24242a"/><path d="M0 0H5V5H0ZM5 5H10V10H5Z" fill="#2c2b33"/></pattern></defs>'+
 '<rect x="0" y="11.25" width="120" height="67.5" fill="url(#'+checkerId+')"/>'+
 '<g class="sm-endpoints">'+staticArt+'</g>'+
 '<g class="sm-motion" opacity="0">'+emblem(34,34)+'</g>'+
 '<rect class="sm-playhead" y="77" width="0" height="2" fill="#36C5D6"/></svg>';
}
function escapeXml(value:string):string{return value.replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[c]!));}

// Fit the transition and its delay into a short sample clip, independent of selection.
export function createProgressSample(p:Pick<StateMotionPreset,"parameters">) {
 const read=(key:string)=>number(p,'transition.'+key);
 const transitionDurationSeconds=read('durationSeconds'),delaySeconds=read('delaySeconds');
 const visibleDurationSeconds=Math.max(1,transitionDurationSeconds+delaySeconds);
 const timing={
  visibleDurationSeconds,transitionDurationSeconds,delaySeconds,
  alignment:read('alignment'),mode:read('mode'),manualProgress:read('manualProgress'),
  easing:read('easing'),curve:{
   x1:read('curveX1'),y1:read('curveY1'),x2:read('curveX2'),y2:read('curveY2'),
   springFrequency:read('spring.frequency'),springDamping:read('spring.damping'),
   springInitialVelocity:read('spring.initialVelocity'),bounceCount:read('bounce.count'),
   bounceHeightDecay:read('bounce.heightDecay'),bounceTimeDecay:read('bounce.timeDecay'),
   bounceHangTime:read('bounce.hangTime'),anticipation:read('anticipation'),overshoot:read('overshoot'),
  },
 };
 return (fraction:number)=>evaluateProgress({...timing,visibleElapsedSeconds:fraction*visibleDurationSeconds}).result.easedProgress;
}

export function createMotionSample(p:Pick<StateMotionPreset,"parameters">&{category?:string},tile=false){
 const progress=createProgressSample(p);
 const pip=tile&&p.category==='Picture in Picture';
 const a=position(p,'a'),b=position(p,'b'),anchorA=anchor(p,'a'),anchorB=anchor(p,'b');
 const pair=(key:string)=>[number(p,'transform.'+key+'.a'),number(p,'transform.'+key+'.b')] as const;
 const sx=pair('scaleX'),sy=pair('scaleY'),angle=pair('rotation'),alpha=pair('opacity');
 return (fraction:number,endpoint?:0|1)=>{
  const t=endpoint??progress(fraction);
  const mix=(from:number,to:number)=>from+(to-from)*t;
  const crop=(edge:string)=>clampOpacity(mix(number(p,'crop.'+edge+'.a'),number(p,'crop.'+edge+'.b')));
  const pipGeometry=()=>{
   const left=crop('left'),top=crop('top');
   const width=Math.max(0,120*(1-left-crop('right'))),height=Math.max(0,67.5*(1-top-crop('bottom')));
   const enabled=p.parameters[t<.5?'stroke.enabled.a':'stroke.enabled.b']===true;
   return {x:rounded(-60+120*left),y:rounded(-33.75+67.5*top),width:rounded(width),height:rounded(height),
    rx:rounded(crop('cornerRadius')*Math.min(width,height)/2),
    stroke:enabled?rounded(Math.max(0,mix(number(p,'stroke.width.a'),number(p,'stroke.width.b')))/8):0};
  };
  const x=60+(mix(a.x,b.x)-.5)*(tile?120:60),y=45+(mix(a.y,b.y)-.5)*(tile?67.5:45);
  return {
   ...(pip?{mask:pipGeometry()}:{}),
   transform:`translate(${rounded(x)} ${rounded(y)}) rotate(${rounded(mix(...angle)*180/Math.PI)}) scale(${rounded(mix(...sx))} ${rounded(mix(...sy))})${shift((.5-mix(anchorA.x,anchorB.x))*(pip?120:34),(.5-mix(anchorA.y,anchorB.y))*(pip?67.5:34))}`,
   opacity:Math.max(0,Math.min(1,mix(...alpha))),
  };
 };
}

// Compact grid shows a single illustrative pose. List mode keeps the annotated
// diagram and scrub controls. Both sample the same progress engine.
export function renderTileSvg(p:StateMotionPreset):string{
 const pip=p.category==='Picture in Picture';
 const id='tile-'+p.presetId.replace(/[^a-zA-Z0-9_-]/g,'-');
 const {a,b}=traversal(p);
 const pose=createMotionSample(p,true)(0,pip||b.alpha>=a.alpha?1:0);
 const tint='<linearGradient id="'+id+'-color" x2="0" y2="1"><stop stop-color="'+(pip?'#54209e':'#327efd')+'"/><stop offset="1" stop-color="'+(pip?'#ba44d4':'#16338b')+'"/></linearGradient>';
 const mask=pose.mask;
 const box=mask?`x="${mask.x}" y="${mask.y}" width="${mask.width}" height="${mask.height}" rx="${mask.rx}"`:'';
 const paint=(key:string)=>{
  const color=p.parameters[key+'.b']??canonicalDefault(key+'.b');
  return typeof color==='string'&&/^#[a-f0-9]{6}$/i.test(color)?color:'#ffffff';
 };
 const clip=mask?`<linearGradient id="${id}-border"><stop stop-color="${paint('stroke.color1')}"/><stop offset="1" stop-color="${paint('stroke.color2')}"/></linearGradient><clipPath id="${id}-window"><rect class="sm-tile-mask" ${box}/></clipPath>`:'';
 const frame=mask
  ?`<g clip-path="url(#${id}-window)"><rect x="-60" y="-33.75" width="120" height="67.5" fill="url(#${id}-color)"/><circle cy="-7" r="14" fill="#fff7ff"/><path fill="#fff7ff" d="M-22 23Q0 -8 22 23V34H-22Z"/></g><rect class="sm-tile-border" ${box} fill="none" stroke="url(#${id}-border)" stroke-width="${mask.stroke}"/>`
  :'<g transform="scale(1.52)"><rect x="-16" y="-16" width="32" height="32" rx="8" fill="#122343"/><path d="M-9 6L-4 -6 2 6 8 -6" stroke="url(#'+id+'-color)" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>';
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 11.25 120 67.5" role="img" aria-label="'+escapeXml(p.name+' · '+describePresetMotion(p))+'">'+
 '<defs>'+tint+clip+'<pattern id="'+id+'-check" patternUnits="userSpaceOnUse" width="8" height="8"><rect width="8" height="8" fill="#272727"/><path d="M0 0H4V4H0ZM4 4H8V8H4Z" fill="#242424"/></pattern></defs>'+
 '<rect y="11.25" width="120" height="67.5" fill="url(#'+id+'-check)"/>'+
 '<g class="sm-endpoints" transform="'+pose.transform+'" opacity="1"><g opacity="'+pose.opacity+'">'+frame+'</g></g>'+
 '<g class="sm-motion" opacity="0">'+frame+'</g><rect class="sm-playhead" y="78" width="0" height=".75" fill="#aaa"/></svg>';
}
