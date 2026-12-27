// Original explanatory endpoint previews in canonical units.
import {evaluateProgress} from "../../../progress/progressEngine.ts";
import {canonicalDefault} from '../domain/parameterValues.ts';
import type {StateMotionPreset} from '../domain/presetSchema.ts';
function number(p:Pick<StateMotionPreset,"parameters">,id:string):number{const value=p.parameters[id]??canonicalDefault(id);return typeof value==='number'&&Number.isFinite(value)?value:0;}
function position(p:Pick<StateMotionPreset,"parameters">,state:'a'|'b'):{x:number;y:number}{const value=p.parameters['transform.position.'+state];return value&&typeof value==='object'?value:{x:.5,y:.5};}
const anchor=(p:Pick<StateMotionPreset,'parameters'>,state:'a'|'b')=>{
 const value=p.parameters['transform.anchor.'+state];return value&&typeof value==='object'?value:{x:.5,y:.5};
};
const rounded=(value:number)=>Number(value.toFixed(6));
const shift=(x:number,y:number)=>x!==0||y!==0?` translate(${rounded(x)} ${rounded(y)})`:'';

export function describePresetMotion(p:Pick<StateMotionPreset,"parameters">):string{
 const a=position(p,'a'),b=position(p,'b'),parts:string[]=[];
 if(a.x!==b.x||a.y!==b.y)parts.push('position change');
 const sx=number(p,'transform.scaleX.b'),sy=number(p,'transform.scaleY.b');
 if(sx!==1||sy!==1)parts.push(`scale ${sx.toFixed(2)}x/${sy.toFixed(2)}x`);
 const rotation=number(p,'transform.rotation.b')*180/Math.PI;
 if(rotation)parts.push(`rotate ${rounded(rotation)}°`);
 const opacityA=number(p,'transform.opacity.a'),opacityB=number(p,'transform.opacity.b');
 if(opacityA!==opacityB)parts.push(`opacity ${rounded(opacityA*100)}→${rounded(opacityB*100)}%`);
 return parts.join(', ')||'static';
}
function emblem(width:number,height:number,ghost=false){
 const shape=`<rect x="${-width/2}" y="${-height/2}" width="${width}" height="${height}" rx="${width*.23}" fill="${ghost?'none':'#241945'}" stroke="${ghost?'#938baa':'#593a96'}"/>`;
 if(ghost)return shape;
 return shape+`<g transform="scale(${width/34} ${height/34})">
  <path d="M-9 -6 L-3 0 L-9 6" stroke="#b38aff" stroke-width="5" stroke-linejoin="round" stroke-linecap="round" fill="none"/>
  <path d="M1 -6 L7 0 L1 6" stroke="#59e0d4" stroke-width="5" stroke-linejoin="round" stroke-linecap="round" fill="none"/></g>`;
}
export function renderPreviewSvg(p:StateMotionPreset):string{
 const endpoint=(state:'a'|'b')=>{
  const point=position(p,state),sx=number(p,'transform.scaleX.'+state),sy=number(p,'transform.scaleY.'+state);
  const rotation=rounded(number(p,'transform.rotation.'+state)*180/Math.PI);
  const pivot=anchor(p,state),width=34*Math.abs(sx),height=34*Math.abs(sy);
  const flip=(sx<0||sy<0)?` scale(${sx<0?-1:1} ${sy<0?-1:1})`:'';
  const ghost=state==='a'&&number(p,'transform.opacity.b')>.1;
  const opacity=state==='a'?(ghost?.45:.85):Math.min(1,Math.max(0,number(p,'transform.opacity.b')));
  return `<g transform="translate(${rounded(60+(point.x-.5)*60)} ${rounded(45+(point.y-.5)*45)}) rotate(${rotation})${flip}${shift((.5-pivot.x)*width,(.5-pivot.y)*height)}" opacity="${opacity.toFixed(2)}">${emblem(34*Math.abs(sx),34*Math.abs(sy),ghost)}</g>`;
 };
 const checkerId='sm-check-'+(p.presetId??p.name).replace(/[^a-zA-Z0-9_-]/g,'-');
 return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 11.25 120 67.5" role="img" aria-label="${escapeXml(p.name)}: schematic ${escapeXml(describePresetMotion(p))}">
 <defs><pattern id="${checkerId}" patternUnits="userSpaceOnUse" width="10" height="10"><rect width="10" height="10" fill="#24242a"/><path d="M0 0H5V5H0ZM5 5H10V10H5Z" fill="#2c2b33"/></pattern></defs>
 <rect x="0" y="11.25" width="120" height="67.5" fill="url(#${checkerId})"/>
 <g class="sm-endpoints">${endpoint('a')}${endpoint('b')}</g>
 <g class="sm-motion" opacity="0">${emblem(34,34)}</g>
 <rect class="sm-playhead" y="77" width="0" height="2" fill="#36C5D6"/></svg>`;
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

export function createMotionSample(p:Pick<StateMotionPreset,"parameters">){
 const progress=createProgressSample(p);
 const a=position(p,'a'),b=position(p,'b'),anchorA=anchor(p,'a'),anchorB=anchor(p,'b');
 const pair=(key:string)=>[number(p,'transform.'+key+'.a'),number(p,'transform.'+key+'.b')] as const;
 const sx=pair('scaleX'),sy=pair('scaleY'),angle=pair('rotation'),alpha=pair('opacity');
 return (fraction:number,endpoint?:0|1)=>{
  const t=endpoint??progress(fraction);
  const mix=(from:number,to:number)=>from+(to-from)*t;
  const x=60+(mix(a.x,b.x)-.5)*60,y=45+(mix(a.y,b.y)-.5)*45;
  return {
   transform:`translate(${rounded(x)} ${rounded(y)}) rotate(${rounded(mix(...angle)*180/Math.PI)}) scale(${rounded(mix(...sx))} ${rounded(mix(...sy))})${shift((.5-mix(anchorA.x,anchorB.x))*34,(.5-mix(anchorA.y,anchorB.y))*34)}`,
   opacity:Math.max(0,Math.min(1,mix(...alpha))),
  };
 };
}
