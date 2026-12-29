import type {ParameterValues} from './presetSchema.ts';

// Positive content motion moves the source window in the opposite direction.
// The same delta on the source anchor cancels that movement in output space,
// including when the clip is rotated, mirrored or scaled non-uniformly.
export function cropOffset(values:ParameterValues,state:string,axis:'x'|'y'){
 const [start,end]=(axis==='x'?['left','right']:['top','bottom']).map(edge=>'crop.'+edge+'.'+state);
 const a=Number(values[start]??0),b=Number(values[end]??0);
 const margin=(a+b)/2,offset=(b-a)/2;
 const key='transform.anchor.'+state;
 const point=values[key];
 const anchor=typeof point==='object'?point:{x:.5,y:.5};
 return {margin,offset,patch(next:number):ParameterValues{
  if(!Number.isFinite(next)||margin>=.5||Math.abs(next)>margin+1e-10)return {};
  const bounded=Math.max(-margin,Math.min(margin,next));
  return {[start]:margin-bounded,[end]:margin+bounded,
   [key]:{...anchor,[axis]:anchor[axis]+offset-bounded}};
 }};
}
