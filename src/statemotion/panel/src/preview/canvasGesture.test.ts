import assert from 'node:assert/strict';
import {stagePoint,beginCanvasGesture,canvasPatch} from './canvasGesture.ts';
import {validateParameterValues} from '../domain/parameterValues.ts';
const p={ 'transform.position.a':{x:.5,y:.5},'transform.anchor.a':{x:.5,y:.5}, 'transform.scaleX.a':2,'transform.scaleY.a':1, 'transform.rotation.a':Math.PI/2 };
assert.deepEqual(stagePoint({left:0,top:0,width:640,height:640},{x:320,y:320}),{x:160,y:90});
assert.equal(stagePoint({left:0,top:0,width:0,height:640},{x:320,y:320}),null);
assert.equal(beginCanvasGesture(p,'a','rotate',{x:160,y:90}),null);
const scale=beginCanvasGesture(p,'a','scale',{x:200,y:90})!;
const scaled=canvasPatch(scale,{x:240,y:90})!;
assert.deepEqual(scaled,{'transform.scaleX.a':4,'transform.scaleY.a':2});
const huge=canvasPatch(scale,{x:100000,y:90})!;
assert.equal(huge['transform.scaleX.a'],100);assert.ok(validateParameterValues(huge).ok);
const rotation=beginCanvasGesture(p,'a','rotate',{x:200,y:90})!;
assert.ok(Math.abs(Number(canvasPatch(rotation,{x:160,y:130})!['transform.rotation.a'])-Math.PI)<1e-12);
assert.equal(canvasPatch(rotation,{x:160,y:90}),null);
const anchor=beginCanvasGesture(p,'a','anchor',{x:160,y:90})!;
const changed=canvasPatch(anchor,{x:180,y:106})!;
assert.deepEqual(changed['transform.position.a'],{x:.5625,y:.5+16/180});
const newAnchor=changed['transform.anchor.a'] as {x:number;y:number};
assert.ok(Math.abs(newAnchor.x-(.5+16/640))<1e-12);
assert.ok(Math.abs(newAnchor.y-(.5-20/180))<1e-12);
// Verify pivot compensation preserves projected content for a non-uniform, rotated object.
function projected(source: {x:number;y:number},position:{x:number;y:number},a:{x:number;y:number}){
 const x=(source.x-a.x)*320*2,y=(source.y-a.y)*180;
 return {x:position.x*320-y,y:position.y*180+x};
}
const v1=projected({x:.2,y:.8},p['transform.position.a'],p['transform.anchor.a']),v2=projected({x:.2,y:.8},changed['transform.position.a'] as {x:number;y:number},newAnchor);
assert.ok(Math.hypot(v1.x-v2.x,v1.y-v2.y)<1e-10);
assert.deepEqual(canvasPatch(scale,scale.origin),{});
assert.equal(canvasPatch(scale,{x:NaN,y:0}),null);
console.log('PASS letterbox geometry, bounded uniform scaling, rotation, anchored pivot compensation and invalid gesture rejection');
