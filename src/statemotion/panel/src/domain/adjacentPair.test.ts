import assert from 'node:assert/strict';
import {planAdjacentPair} from './adjacentPair.ts';
import {curveFromSamples,linearCurve} from './advancedCurve.ts';
const f=8467200000n,t=(n:number)=>String(f*BigInt(n));
const original=[{ticks:t(2),value:20,interpolation:1},{ticks:t(10),value:40,interpolation:0},{ticks:t(20),value:80,interpolation:0},{ticks:t(29),value:30,interpolation:2}];
const input={property:'Opacity' as const,curve:curveFromSamples([0,2],'speed'),original,playheadTicks:t(15),frameTicks:String(f),inTicks:t(0),outTicks:t(30),linearMode:0};
const plan=planAdjacentPair(input);
assert.equal(plan.left.ticks,t(10));assert.equal(plan.right.ticks,t(20));assert.equal(plan.keys.length,9);assert.ok(Math.abs(Number(plan.keys[4].value)-50)<1e-8);
assert.deepEqual(plan.original,original);assert.equal(plan.keys[0].timeTicks,t(11));assert.equal(plan.keys.at(-1)?.timeTicks,t(19));
for(const [override,msg] of [
 [{playheadTicks:t(10)},/strictly between/],[{playheadTicks:t(0)},/No adjacent/],
 [{playheadTicks:t(5)},/Linear/],[{curve:linearCurve()},/does not change/],
 [{outTicks:t(20)},/inside/],[{original:[...original,original[1]]},/ambiguous/],
 [{curve:curveFromSamples([0,3,1])},/overshoot/]
] as const)assert.throws(()=>planAdjacentPair({...input,...override}),msg);
console.log('PASS exact adjacent-frame pair sampling, untouched endpoints, scalar bounds and ambiguity/linear-mode refusal');
