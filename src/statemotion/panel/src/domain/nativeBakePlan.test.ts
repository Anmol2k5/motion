import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';
import {bakeCompatibility,planNativeBake,parseRange,TICKS_PER_SECOND} from './nativeBakePlan.ts';
import {curveFromSamples} from './advancedCurve.ts';
const range={inTicks:String(TICKS_PER_SECOND*2n),outTicks:String(TICKS_PER_SECOND*5n),frameTicks:String(TICKS_PER_SECOND/30n)};
const files=fs.readdirSync(path.resolve(import.meta.dirname,'../../presets/bundled')).filter(x=>x.endsWith('.stmpreset'));
let compatible=0;
for(const f of files){const p=JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname,'../../presets/bundled',f),'utf8'));const c=bakeCompatibility(p);
 if(!c.ok)continue;
 compatible++;
 const plan=planNativeBake(p,range,{Position:{x:.5,y:.5},Scale:100,Rotation:0,Opacity:100},c.properties,{density:'adaptive'});
 for(const prop of plan){assert.equal(prop.keys[0].timeTicks,range.inTicks);assert.equal(prop.keys.at(-1)?.frame,89);assert.ok(prop.keys.every((k,i)=>!i||BigInt(k.timeTicks)>BigInt(prop.keys[i-1].timeTicks)))}
}
assert.equal(compatible,57);
const prop={parameters:{'transform.scaleX.b':2,'transform.scaleY.b':2,'transition.alignment':2}};
const args=[prop,range,{Scale:100},['Scale']] as const;
const dense=planNativeBake(prop,range,{Scale:100},['Scale'],{density:'every-frame',curve:curveFromSamples([0,2],'speed')})[0].keys;
assert.equal(dense.length,90);assert.equal(dense[0].value,100);
assert.ok(Math.abs(Number(dense[45].value)-125)<1e-7);
const adaptive=planNativeBake(prop,range,{Scale:100},['Scale'],{density:'adaptive',curve:curveFromSamples([0,2],'speed'),tolerance:.001})[0].keys;
assert.ok(adaptive.length<dense.length);
for(let i=1;i<adaptive.length;i++){const a=adaptive[i-1],b=adaptive[i];for(let j=a.frame;j<=b.frame;j++){const t=(j-a.frame)/(b.frame-a.frame);assert.ok(Math.abs(Number(dense[j].value)-(Number(a.value)+(Number(b.value)-Number(a.value))*t))<=.100001)}}
assert.throws(()=>parseRange({...range,outTicks:'100'}));assert.throws(()=>parseRange({...range,frameTicks:'1'}));
assert.throws(()=>planNativeBake(prop,range,{Scale:100},['Scale','Scale'],{density:'adaptive'}));
assert.throws(()=>planNativeBake({parameters:{'transform.scaleX.b':2}},range,{Scale:100},['Scale'],{density:'adaptive'}));
console.log('PASS exact source ticks, all 57 compatible presets, native progress, speed-curve editing, bounded adaptive frame error and refusal cases');
{
 const p={parameters:{'transform.scaleX.b':2,'transform.scaleY.b':2,'transform.opacity.a':0,'transition.alignment':0}};
 const plans=planNativeBake(p,range,{Scale:100,Opacity:100},['Scale','Opacity'],{density:'every-frame',propertyTiming:{Scale:{durationSeconds:1,delaySeconds:1},Opacity:{durationSeconds:.5}}});
 assert.equal(plans[0].keys[29].value,100,'scale delay');assert.equal(plans[0].keys[60].value,200,'scale completes');
 assert.equal(plans[1].keys[15].value,100,'opacity completes earlier');
 assert.throws(()=>planNativeBake(p,range,{Scale:100},['Scale'],{density:'every-frame',propertyTiming:{Scale:{delaySeconds:-1}}}));
}
console.log('PASS independent native keyframe property timing');
