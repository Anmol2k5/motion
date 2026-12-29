import type {ParameterValues} from './presetSchema.ts';

export const groups=['transform','crop','stroke','glow','shadow','motionBlur','transition','anchor'] as const;
export const routes=['All','A → A','A → B','B → A','B → B','Transition','Anchor'] as const;
export type Route=typeof routes[number];

export function transfer(values:ParameterValues,route:Route,include:Set<string>):ParameterValues {
 const result:ParameterValues={};
 for(const [id,value] of Object.entries(values)){
  const group=id.startsWith('transform.anchor.')?'anchor':id.split('.')[0];
  if(!include.has(group))continue;
  if(route==='All'||route.toLowerCase()===group)result[id]=value;
  else if(route.includes('→')&&id.endsWith('.'+route[0].toLowerCase())){
   result[id.slice(0,-1)+route.slice(-1).toLowerCase()]=value;
  }
 }
 return result;
}

export function sameSettings(a:ParameterValues,b:ParameterValues){
 const normalized=(v:ParameterValues[string])=>v==="frameCenter"||v==="sourceCenter"?{x:.5,y:.5}:v;
 const near=(x:number,y:number)=>Math.abs(x-y)<1e-6;
 return Object.keys(a).length===Object.keys(b).length&&Object.entries(a).every(([key,raw])=>{
  const x=normalized(raw),y=normalized(b[key]);
  if(typeof x==='number'&&typeof y==='number')return near(x,y);
  if(typeof x==='object'&&typeof y==='object')return near(x.x,y.x)&&near(x.y,y.y);
  return x===y;
 });
}
