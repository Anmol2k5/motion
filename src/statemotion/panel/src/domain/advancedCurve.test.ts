import assert from 'node:assert/strict';
import {linearCurve,compileCurve,insertKnot,removeKnot,moveKnot,moveHandle,reverseCurve,parseCurve,presetCurve,validateCurve,curveFromSamples} from './advancedCurve.ts';
const near=(a:number,b:number,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,`${a} != ${b}`);
const base=moveHandle(moveHandle(linearCurve(),0,'outgoing',{x:.2,y:-.5}),1,'incoming',{x:.8,y:1.5});
const split=insertKnot(base,.43);assert.equal(split.knots.length,3);
for(let i=0;i<=100;i++){const t=i/100;near(compileCurve(base).progress(t),compileCurve(split).progress(t))}
assert.equal(removeKnot(split,1).knots.length,2);
const moved=moveKnot(split,1,{x:.91,y:1.2});assert.equal(moved.knots[1].x,.91);validateCurve(moved);
const speed=curveFromSamples([0,2],'speed');
for(let i=0;i<=100;i++){const t=i/100;near(compileCurve(speed).progress(t),t*t)}
const reversed=reverseCurve(speed);for(let i=0;i<=100;i++){const t=i/100;near(compileCurve(reversed).progress(t),1-(1-t)**2)}
assert.deepEqual(parseCurve(JSON.stringify(base)),base);
for(const p of ['linear','spring','bounce','elastic','ease'] as const){
  const f=compileCurve(presetCurve(p));assert.equal(f.progress(0),0);assert.equal(f.progress(1),1);
  assert.ok(Array.from({length:1001},(_,i)=>f.progress(i/1000)).every(Number.isFinite));
}
assert.throws(()=>validateCurve({...base,knots:[base.knots[1],base.knots[0]]}));
assert.throws(()=>curveFromSamples([0,0],'speed'));assert.throws(()=>curveFromSamples([0,NaN,1]));
assert.throws(()=>moveHandle(base,0,'incoming',{x:0,y:0}));
assert.throws(()=>compileCurve(base).progress(Infinity));assert.throws(()=>parseCurve(' '.repeat(100001)));
console.log('PASS validated multi-segment cubic curves, exact split, speed integral, overshoot, reversal, malformed inputs');
