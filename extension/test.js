import {apply} from './engine.js';
import presets from './catalog.json';
import assert from 'node:assert/strict';
async function test(preset,fps,animated=false){
 let locked=false,transactions=0;
 const props=['Scale','Position','Rotation','Opacity'].map((name,i)=>{
  const keys=[];let active=animated;
  return {displayName:name,keys,isTimeVarying:()=>active,areKeyframesSupported:async()=>true,
   getValueAtTime:async()=>({value:[100,[.5,.5],0,90][i]}),
   createSetTimeVaryingAction:()=>()=>{active=true},
   createKeyframe:value=>({value}),createAddKeyframeAction:key=>{assert(locked&&active);return ()=>keys.push(key)},
   getKeyframeListAsTickTimes:()=>keys.map(k=>k.position)};
 });
 const chain={getComponentCount:()=>2,getComponentAtIndex:i=>({getDisplayName:async()=>i?'Opacity':'Motion',getParamCount:()=>i?1:3,getParam:j=>props[i?3:j]})};
 const item={getSpeed:()=>1,isSpeedReversed:()=>0,getComponentChain:()=>chain,getInPoint:()=>({seconds:7}),getOutPoint:()=>({seconds:12})};
 const project={getActiveSequence:()=>({getTimebase:()=>String(254016000000/fps),getSelection:()=>({getTrackItems:()=>[item]})}),
 lockedAccess:f=>{locked=true;f();locked=false},executeTransaction:f=>{assert(locked);transactions++;const list=[];f({addAction:a=>!!list.push(a)});list.forEach(a=>a());return true}};
 const run=()=>apply({Project:{getActiveProject:()=>project},TickTime:{createWithSeconds:seconds=>({seconds})},PointF:class {constructor(x,y){Object.assign(this,{x,y})}}},preset);
 if(animated){await assert.rejects(run,/already animated/);assert.equal(transactions,0);return}
 assert(await run()>0,preset.name);assert.equal(transactions,2);
 for(const {keys,displayName} of props){
  let last=0;
  for(const {position:{seconds},value} of keys){
   assert(seconds>last&&seconds>=7&&seconds<12);last=seconds;
   if(displayName==='Position')assert([value.x,value.y].every(Number.isFinite));
   else assert(Number.isFinite(value));
  }
 }
 if(preset.name==='Gentle Push'){
  assert.equal(props[0].keys[0].value,95);assert.equal(props[0].keys.at(-1).value,105);
 }
 await assert.rejects(run,/already animated/);assert.equal(transactions,2);
}
(async()=>{for(const p of presets)for(const fps of [24,30000/1001,60]){await test(p,fps);await test(p,fps,true)}console.log(presets.length*6,'simulated tests passed')})();
