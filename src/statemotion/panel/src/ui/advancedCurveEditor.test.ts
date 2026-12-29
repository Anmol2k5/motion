import assert from 'node:assert/strict';
import {installDom,TestElement} from '../testing/dom.ts';
import {mountAdvancedCurveEditor} from './advancedCurveEditor.ts';
import {linearCurve,compileCurve} from '../domain/advancedCurve.ts';
const {container,document}=installDom(),storage=new Map<string,string>();
(globalThis as any).localStorage={getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v)};
const changes:any[]=[];
const editor=mountAdvancedCurveEditor(container,{onChange:c=>changes.push(c)});
const root=container as unknown as TestElement;
const action=(id:string)=>root.querySelector('[data-action="'+id+'"]')!;
await action('curve-add').dispatch('click');assert.equal(editor.getCurve().knots.length,3);
await action('curve-undo').dispatch('click');assert.equal(editor.getCurve().knots.length,2);
await action('curve-redo').dispatch('click');assert.equal(editor.getCurve().knots.length,3);
const mode=root.querySelector('[aria-label="Graph mode"]')!;mode.value='speed';await mode.dispatch('change');
assert.equal(editor.getCurve().mode,'speed');assert.ok(Math.abs(compileCurve(editor.getCurve()).progress(.3)-.3)<1e-7);
const name=root.querySelector('[aria-label="Curve name"]')!;name.value='Speed';await action('curve-save').dispatch('click');
assert.ok(storage.size===1);editor.setCurve(linearCurve());
const saved=root.querySelector('[aria-label="Saved curves"]')!;saved.value='Speed';await action('curve-load').dispatch('click');
assert.equal(editor.getCurve().mode,'speed');
const exchange=root.querySelector('[aria-label="Curve document JSON"]')!;exchange.value=JSON.stringify(linearCurve());await action('curve-import').dispatch('click');assert.equal(editor.getCurve().mode,'value');
exchange.value='{"mode":"unexpected"}';await action('curve-import').dispatch('click');assert.equal(editor.getCurve().mode,'value');
assert.ok(changes.length>=6);
// An interrupted drag must not commit a transient graph to the parent.
const before=editor.getCurve(),prior=changes.length;
await root.querySelector('.curve-h-0-outgoing')!.dispatch('mousedown');
await document.dispatch('mousemove',{clientX:91,clientY:100});
await document.dispatch('keydown',{key:'Escape'});
await document.dispatch('mouseup');assert.equal(changes.length,prior);assert.deepEqual(editor.getCurve(),before);
// A responsive resize changes the viewBox mapping; cancel, do not commit.
await root.querySelector('.curve-h-0-outgoing')!.dispatch('mousedown');
const svg=root.querySelector('svg')!;svg.getBoundingClientRect=()=>({left:0,top:0,width:160,height:200});
await document.dispatch('mousemove',{clientX:90,clientY:100});await document.dispatch('mouseup');
assert.equal(changes.length,prior);assert.deepEqual(editor.getCurve(),before);
// Detached editor must ignore later mouse callbacks.
await root.querySelector('.curve-h-0-outgoing')!.dispatch('mousedown');
editor.dispose();await document.dispatch('mouseup');assert.equal(changes.length,prior);assert.equal(root.children.length,0);
console.log('PASS mounted graph editor: add/undo/redo, speed mode, saved curves, validated import and disposal');

// The advanced graph's transport is a calculated local sample, not a host action.
const {container:transportContainer}=installDom();
const transportEditor=mountAdvancedCurveEditor(transportContainer,{});
const transportRoot=transportContainer as unknown as TestElement;
const scrub=transportRoot.querySelector('[aria-label="Scrub curve sample time"]')!;
scrub.value='500';await scrub.dispatch('input');
assert.match(scrub.getAttribute('aria-valuetext')!,/50.0% time/);
assert.match(transportRoot.querySelector('.sm-curve-readout')!.textContent,/value 0.500/);
assert.equal(transportRoot.querySelector('.sm-curve-playhead')!.getAttribute('x1'),'160');
const play=transportRoot.querySelector('[data-action="curve-play"]')!;
await play.click();assert.equal(play.textContent,'Pause');assert.equal(play.getAttribute('aria-pressed'),'true');
await play.click();assert.equal(play.textContent,'Play');assert.equal(play.getAttribute('aria-pressed'),'false');
await play.click();scrub.value='250';await scrub.dispatch('input');
assert.equal(play.textContent,'Play');assert.match(scrub.getAttribute('aria-valuetext')!,/25.0%/);
transportEditor.dispose();
console.log('PASS advanced graph scrub, explicit playback, pause, readout and teardown');
