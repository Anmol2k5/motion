const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const ctx={document:{getElementById(){return {addEventListener(){}}}}};
vm.runInNewContext(fs.readFileSync(__dirname+'/panel/main.js','utf8'),ctx);
async function test(kind,fps,animated=false){
 const keys=[], opacity=['out','fade'].includes(kind);
 let active=animated,locked=false;
 const param={displayName:opacity?'Opacity':'Scale',isTimeVarying:()=>active,areKeyframesSupported:()=>true,
 getValueAtTime:()=>opacity?{value:80}:120,createSetTimeVaryingAction:v=>()=>{active=v},
 createKeyframe:value=>({value}),createAddKeyframeAction:key=>{assert(active);return ()=>keys.push(key)},
 getKeyframeListAsTickTimes:()=>keys.map(k=>k.position)};
 const chain={getComponentCount:()=>2,getComponentAtIndex:i=>({getDisplayName:()=>i?'Opacity':'Motion',getParamCount:()=>1,getParam:()=>i===Number(opacity)?param:{displayName:'Other'}})};
 const item={getSpeed:()=>1,isSpeedReversed:()=>0,getComponentChain:()=>chain,getInPoint:()=>({seconds:5}),getOutPoint:()=>({seconds:9})};
 const project={getActiveSequence:()=>({getTimebase:()=>String(254016000000/fps),getSelection:()=>({getTrackItems:()=>[item]})}),
 lockedAccess:f=>{locked=true;f();locked=false},executeTransaction:f=>{assert(locked);const list=[];f({addAction:a=>!!list.push(a)});list.forEach(a=>a());return true}};
 const run=()=>ctx.apply({Project:{getActiveProject:()=>project},TickTime:{createWithSeconds:seconds=>({seconds})}},kind,1);
 if(animated){await assert.rejects(run,/already animated/);assert.equal(keys.length,0);return}
 assert.equal(await run(),fps+1);
 assert.equal(keys[0].position.seconds,kind==='out'?8-1/fps:5);
 assert(keys.every(k=>Number.isFinite(k.value)&&k.position.seconds<9));
 const endpoints={fade:[0,80],out:[80,0],push:[120,138],pull:[138,120],pop:[0,120],pulse:[120,120]};
 for(const [i,k] of [keys[0],keys.at(-1)].entries())assert(Math.abs(k.value-endpoints[kind][i])<1e-6);
}
(async()=>{for(const k of ['fade','out','push','pull','pop','pulse'])for(const fps of [24,30,60]){await test(k,fps);await test(k,fps,true)}console.log('36 simulated host checks passed')})();
