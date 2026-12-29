import {statePreview} from './statePreview.ts';
import assert from 'node:assert/strict';
import {installDom,TestElement} from '../testing/dom.ts';
import {InspectorView} from './inspector.ts';
import {PremiereAdapter} from '../host/premiereAdapter.ts';
import {UxpHostBridge} from '../host/uxpHost.ts';
import type {ParameterValues} from '../domain/presetSchema.ts';

let selected=[{clipId:'a'}],readAttempts=0,commits=0,staged:ParameterValues={},watch:(()=>void)|undefined,stopped=0;
const original:ParameterValues={'transform.position.a':{x:.5,y:.5},'transform.anchor.a':{x:.5,y:.5},'transform.scaleX.a':2,'transform.scaleY.a':1,'transform.rotation.a':0};
const state:Record<string,ParameterValues>={a:{...original},b:{...original,'transform.scaleX.a':6}};
const adapter=new PremiereAdapter({
 watchChanges(listener){watch=listener;return()=>{stopped++;if(watch===listener)watch=undefined;};},
 getSelection:async()=>selected,hasStateMotionEffect:async()=>true,getContract:async()=>({schemaVersion:1,parameterCount:72,bindingRevision:6}),
 readLogical:async(c,id)=>{readAttempts++;return state[c.clipId][id];},
 writeLogical:async(c,id,value)=>{staged[id]=value;},enumerateParamIndex:async()=>0,
 beginUndo:async()=>{staged={};},endUndo:async()=>{Object.assign(state[selected[0].clipId],staged);commits++;},
 cancelUndo:async()=>{staged={};},removeEffect:async()=>{},applyEffect:async()=>{},
});
const {container,document}=installDom();const root=container as unknown as TestElement;
const view=new InspectorView(adapter,{confirmReset:async()=>true});
await view.render(container);
// Exercise the standalone gesture component independently of the read-only Manage preview.
const canvasValues={...original};
const canvas=statePreview(canvasValues,async patch=>{
 await adapter.writeParameters(selected[0],patch);
 Object.assign(canvasValues,patch);
 canvas.refresh();
});
container.append(canvas.panel);
const editor=canvas.panel as unknown as TestElement;
const a=()=>editor.querySelector('.sm-playback')!.querySelectorAll('button')[2];
const mode=(m:string)=>editor.querySelector('[data-canvas-tool="'+m+'"]')!;
const stage=()=>editor.querySelector('.sm-stage')!;
const down=async(x:number,y:number)=>stage().dispatch('mousedown',{clientX:x,clientY:y,button:0});
const move=async(x:number,y:number)=>document.dispatch('mousemove',{clientX:x,clientY:y});
const up=async(x:number,y:number)=>document.dispatch('mouseup',{clientX:x,clientY:y,button:0});
await a().click();await mode('scale').click();
await down(150,100);await move(175,100);assert.equal(commits,0);assert.equal(state.a['transform.scaleX.a'],2);
await up(175,100);assert.equal(commits,1);assert.equal(state.a['transform.scaleX.a'],3);assert.equal(state.a['transform.scaleY.a'],1.5);
assert.equal(canvasValues['transform.scaleX.a'],3);
await mode('rotate').click();await down(150,100);await up(100,150);
assert.equal(commits,2);assert.ok(Math.abs(Number(state.a['transform.rotation.a'])-Math.PI/2)<1e-12);
await mode('anchor').click();await down(100,100);await move(115,115);await up(115,115);
assert.equal(commits,3);assert.ok((state.a['transform.position.a'] as {x:number;y:number}).x>.5);
assert.notDeepEqual(state.a['transform.anchor.a'],original['transform.anchor.a']);
await mode('move').click();await down(100,100);await move(120,100);
await document.dispatch('keydown',{key:'Escape'});await up(120,100);assert.equal(commits,3,'Escape cancels staged canvas motion');
await down(100,100);await move(120,100);selected=[{clipId:'b'}];canvas.cancelGesture();watch!();await up(120,100);assert.equal(commits,3,'selection event cancels staged canvas motion');
await new Promise(r=>setTimeout(r,200));
assert.equal(root.querySelector('[data-param="transform.scaleX.a"]')!.value,'600');
container.append(canvas.panel);await a().click();await down(100,100);canvas.dispose();view.dispose();await up(130,100);
assert.equal(commits,3,'dispose cancels pending canvas motion');
assert.equal(document.listeners.mousemove.length,0);assert.equal(document.listeners.mouseup.length,0);
assert.ok(stopped>=1);
// External parameter change without event must not overwrite old state.
await view.render(container);state.b['transform.scaleX.a']=7;const input=root.querySelector('[data-param="transform.scaleY.a"]')!;input.value='200';
await input.dispatch('change');assert.equal(commits,3);assert.equal(state.b['transform.scaleY.a'],1);
await root.querySelector('[data-action="refresh"]')!.click();await root.querySelector('[data-action="reset"]')!.click();
assert.equal(commits,4);assert.equal(state.b['transform.scaleX.a'],1);assert.equal(state.b['transform.opacity.a'],1);
view.dispose();
assert.ok(readAttempts>0);
// Production event subscription uses the documented runtime constants and detaches.
const bindings:Record<string,()=>void>={};let delivered=0;
const bridge=new UxpHostBridge({EventManager:{addGlobalEventListener:(k:string,f:()=>void)=>bindings[k]=f,removeGlobalEventListener:(k:string)=>delete bindings[k]},
 Constants:{SequenceEvent:{SELECTION_CHANGED:'sel',ACTIVATED:'seq',CLOSED:'seq-close'},ProjectEvent:{ACTIVATED:'project',CLOSED:'project-close',DIRTY:'dirty'}}} as never);
const unsubscribe=bridge.watchChanges(()=>delivered++);assert.equal(Object.keys(bindings).length,6);
const stale=bindings.sel;stale();assert.equal(delivered,1);unsubscribe();stale();assert.equal(delivered,1);assert.equal(Object.keys(bindings).length,0);
console.log('PASS mounted canvas, atomic group commits, stale view/selection/parameter rejection, reset and actual UXP event seam with injected fixtures');
