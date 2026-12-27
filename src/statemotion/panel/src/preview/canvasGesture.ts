// The illustrative canvas is a 320 x 180 composition. Gestures author canonical
// state values through the normal, independently validated host transaction.
import {canonicalDefault,validateParameterValues} from '../domain/parameterValues.ts';
import type {ParameterValues} from '../domain/presetSchema.ts';
export type CanvasTool = 'move'|'scale'|'rotate'|'anchor';
export type Endpoint = 'a'|'b';
export interface CanvasPoint {x:number;y:number}
export interface CanvasRect {left:number;top:number;width:number;height:number}
export function stagePoint(rect:CanvasRect,mouse:CanvasPoint):CanvasPoint|null{
  if(![rect.left,rect.top,rect.width,rect.height,mouse.x,mouse.y].every(Number.isFinite))return null;
  const fit=Math.min(rect.width/320,rect.height/180);
  if(!(fit>0))return null;
  return {x:(mouse.x-rect.left-(rect.width-320*fit)/2)/fit,
          y:(mouse.y-rect.top-(rect.height-180*fit)/2)/fit};
}
const read=(params:ParameterValues,id:string)=>params[id]??canonicalDefault(id);
const point=(params:ParameterValues,id:string):CanvasPoint=>{
  const p=read(params,id);
  return typeof p==='object'&&p&&Number.isFinite(p.x)&&Number.isFinite(p.y)?{...p}:{x:.5,y:.5};
};
const finite=(p:CanvasPoint)=>Number.isFinite(p.x)&&Number.isFinite(p.y);
export interface CanvasGesture{
  tool:CanvasTool;
  endpoint:Endpoint;
  origin:CanvasPoint;
  position:CanvasPoint;
  anchor:CanvasPoint;
  scaleX:number;scaleY:number;rotation:number;
}
export function beginCanvasGesture(params:ParameterValues,endpoint:Endpoint,tool:CanvasTool,origin:CanvasPoint):CanvasGesture|null{
  if(!finite(origin))return null;
  const key=(k:string)=>'transform.'+k+'.'+endpoint;
  const position=point(params,key('position')),anchor=point(params,key('anchor'));
  const scaleX=Number(read(params,key('scaleX'))),scaleY=Number(read(params,key('scaleY'))),rotation=Number(read(params,key('rotation')));
  if(![scaleX,scaleY,rotation].every(Number.isFinite)||scaleX<=0||scaleY<=0)return null;
  if((tool==='rotate'||tool==='scale')&&Math.hypot(origin.x-position.x*320,origin.y-position.y*180)<8)return null;
  return {tool,endpoint,origin:{...origin},position,anchor,scaleX,scaleY,rotation};
}
export function canvasPatch(g:CanvasGesture,destination:CanvasPoint):ParameterValues|null{
  if(!finite(destination))return null;
  const dx=destination.x-g.origin.x,dy=destination.y-g.origin.y;
  if(Math.hypot(dx,dy)<.001)return {};
  const key=(k:string)=>'transform.'+k+'.'+g.endpoint;
  const pivot={x:g.position.x*320,y:g.position.y*180};
  const pos={x:g.position.x+dx/320,y:g.position.y+dy/180};
  const u={x:g.origin.x-pivot.x,y:g.origin.y-pivot.y};
  const v={x:destination.x-pivot.x,y:destination.y-pivot.y};
  let patch:ParameterValues;
  switch(g.tool){
    case 'move': patch={[key('position')]:pos};break;
    case 'anchor':{
      // Move the pivot in the artboard by (dx,dy); inverse-rotate and inverse-scale
      // to find the source anchor. Compensate position in the same transaction so
      // the currently selected state doesn't jump visually.
      const c=Math.cos(g.rotation),s=Math.sin(g.rotation);
      patch={
        [key('position')]:pos,
        [key('anchor')]:{x:g.anchor.x+(c*dx+s*dy)/(g.scaleX*320),y:g.anchor.y+(-s*dx+c*dy)/(g.scaleY*180)},
      };break;
    }
    case 'scale':{
      const ratio=Math.hypot(v.x,v.y)/Math.hypot(u.x,u.y);
      // A shared factor preserves nonuniform scale proportions.
      const factor=Math.max(.0001/Math.min(g.scaleX,g.scaleY),Math.min(100/Math.max(g.scaleX,g.scaleY),ratio));
      patch={[key('scaleX')]:g.scaleX*factor,[key('scaleY')]:g.scaleY*factor};break;
    }
    case 'rotate':{
      if(Math.hypot(v.x,v.y)<2)return null;
      const d=Math.atan2(v.y,v.x)-Math.atan2(u.y,u.x);
      patch={[key('rotation')]:g.rotation+Math.atan2(Math.sin(d),Math.cos(d))};break;
    }
  }
  return validateParameterValues(patch).ok?patch:null;
}
