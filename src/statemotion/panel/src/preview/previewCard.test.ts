// StateMotion Preset Panel — deterministic preview card tests.
// Run: node --experimental-transform-types src/statemotion/panel/src/preview/previewCard.test.ts

import assert from 'node:assert';
import { renderPreviewSvg, describePresetMotion,createMotionSample } from './previewCard.ts';

let passed = 0;
function pass(name: string) { console.log(`PASS  ${name}`); passed++; }

(() => {
  const svg = renderPreviewSvg({ presetId: 'x', name: 'Test', parameters: { 'transform.scaleX.b': 1.2, 'transform.scaleY.b': 1.2, 'transform.rotation.b': 30, 'transform.opacity.a': 0, 'transform.opacity.b': 1 }, category: 'Zooms' } as any);
  assert.ok(svg.startsWith('<svg'), 'output is svg');
  assert.ok(svg.includes('Test'), 'svg includes preset name');
  pass('renderPreviewSvg returns an SVG string with the preset name');
})();

(() => {
  // Determinism: same input -> identical output.
  const p: any = { presetId: 'x', name: 'D', parameters: { 'transform.scaleX.b': 1.5 }, category: 'C' };
  assert.strictEqual(renderPreviewSvg(p), renderPreviewSvg(p), 'deterministic');
  pass('renderPreviewSvg is deterministic');
})();

(() => {
  // Scale is reflected in the SVG geometry.
  const small = renderPreviewSvg({ presetId: 'x', name: 'S', parameters: { 'transform.scaleX.b': 1, 'transform.scaleY.b': 1 }, category: 'C' } as any);
  const big = renderPreviewSvg({ presetId: 'x', name: 'B', parameters: { 'transform.scaleX.b': 1.5, 'transform.scaleY.b': 1.5 }, category: 'C' } as any);
  assert.notStrictEqual(small, big, 'scale change alters preview');
  assert.ok(big.includes('width="51"'), 'big scale encoded as larger width (34*1.5=51)');
  pass('preview reflects scale values');
})();

(() => {
  // Rotation encoded.
  const r = renderPreviewSvg({ presetId: 'x', name: 'R', parameters: { 'transform.rotation.b': Math.PI/4 }, category: 'C' } as any);
  assert.ok(r.includes('rotate(45') || r.includes('45'), 'rotation encoded');
  pass('preview reflects rotation');
})();

(() => {
  // Opacity fade described.
  const d = describePresetMotion({ presetId: 'x', name: 'O', parameters: { 'transform.opacity.a': 0, 'transform.opacity.b': 1 }, category: 'C' } as any);
  assert.ok(/fade|opacity/i.test(d), 'describes fade: ' + d);
  pass('describePresetMotion mentions opacity fade');
})();

console.log(`\nALL PASSED (${passed})`);
const canonical=renderPreviewSvg({name:'Canonical',parameters:{'transform.scaleX.b':1,'transform.scaleY.b':1,'transform.opacity.b':1,'transform.rotation.b':Math.PI/2}} as any);
assert.ok(canonical.includes('opacity="1.00"'),'canonical unit opacity must remain opaque');
assert.ok(canonical.includes('rotate(90)'),'radians convert to display degrees');
assert.ok(canonical.includes('width="34"'),'canonical scale 1 is full size');

const anchored={name:'Anchored',parameters:{'transform.anchor.a':{x:.5,y:.5},'transform.anchor.b':{x:0,y:1},'transform.scaleX.b':2,'transform.scaleY.b':1}};
assert.ok(renderPreviewSvg(anchored as any).includes('translate(34 -17)'));
assert.ok(createMotionSample(anchored as any)(1,1).transform.endsWith('translate(17 -17)'));
assert.ok(!createMotionSample(anchored as any)(0,0).transform.includes('translate(0 0)'));
console.log('PASS endpoint and animated schematic thumbnails account for non-center anchor');
assert.match(renderPreviewSvg(anchored as any),/patternUnits="userSpaceOnUse"/,'transparent thumbnail checker uses SVG rather than unsupported CSS pattern');
