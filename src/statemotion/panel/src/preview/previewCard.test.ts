import { BUNDLED_PRESETS } from '../starter/bundledPresets.ts';
import { ProgressMode } from '../../../../../shared/generated/parameterIds.ts';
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

// All original thumbnails remain well-formed, distinguish actual directions,
// and retain the existing three groups used by MotionPreview's animation.
const byName=(name:string)=>BUNDLED_PRESETS.find(p=>p.name===name)!;
assert.equal(BUNDLED_PRESETS.length,105);
for(const preset of BUNDLED_PRESETS){
 const svg=renderPreviewSvg(preset);
 assert.doesNotMatch(svg,/NaN|Infinity/,'finite thumbnail '+preset.name);
 assert.match(svg,/class="sm-endpoints"/);
 assert.match(svg,/class="sm-motion" opacity="0"/);
 assert.match(svg,/class="sm-playhead" y="77" width="0"/);
 // Generated SVG has an explicit balanced XML element structure.
 const open:string[]=[];
 for(const m of svg.matchAll(/<(\/?)([A-Za-z][\w:-]*)\b[^<>]*?(\/?)>/g)){
  if(m[1])assert.equal(open.pop(),m[2],preset.name+' closing tag');
  else if(!m[3])open.push(m[2]);
 }
 assert.equal(open.length,0,preset.name+' balanced SVG');
}
for(const [name,dir] of [['Left','left'],['Right','right'],['Top','up'],['Bottom','down']] as const){
 const svg=renderPreviewSvg(byName('Dissolve to '+name));
 assert.match(svg,new RegExp('class="sm-direction-cue" data-direction="'+dir+'"'));
 assert.match(svg,/class="sm-travel-line"/);
 assert.match(svg,/class="sm-state-outline sm-state-outline-b" data-opacity="0" data-hidden="true"/,'a fully transparent destination is a visible dashed schematic ghost');
 assert.match(svg,/class="sm-opacity-cue" data-direction="fade-out" data-from="1" data-to="0"/);
}
assert.match(renderPreviewSvg(byName('Drift from Left')),/class="sm-direction-cue" data-direction="right"/);
assert.match(renderPreviewSvg(byName('Quiet Fade')),/class="sm-opacity-cue" data-direction="fade-in" data-from="0" data-to="1"/);
const soft=renderPreviewSvg(byName('Soft Exit'));
assert.match(soft,/class="sm-opacity-cue" data-direction="fade-out"/);
assert.match(soft,/class="sm-scale-cue" data-direction="shrink"/);
assert.match(renderPreviewSvg(byName('Kite Left')),/class="sm-rotation-cue" data-delta-degrees="[^"]+"/);
const reversed={...byName('Dissolve to Right'),parameters:{...byName('Dissolve to Right').parameters,'transition.mode':ProgressMode.BToA}};
assert.match(renderPreviewSvg(reversed),/class="sm-direction-cue" data-direction="left"/);
assert.match(renderPreviewSvg(reversed),/class="sm-opacity-cue" data-direction="fade-in"/);
const hold={...reversed,parameters:{...reversed.parameters,'transition.mode':ProgressMode.HoldA}};
assert.doesNotMatch(renderPreviewSvg(hold),/class="sm-direction-cue"|class="sm-travel-line"|class="sm-opacity-cue"/,'held state cannot be presented as automatic motion');
const dangerous={...byName('Soft Exit'),name:'<&"name>'};
assert.match(renderPreviewSvg(dangerous),/&lt;&amp;&quot;name&gt;/);
console.log('PASS 105 structurally valid finite SVG thumbnails, real directional and opacity cues including transparent endpoints, scale, rotation, reversal, no motion cues for holds and safe escaping');

for(const p of BUNDLED_PRESETS.filter(p=>p.category==='Picture in Picture')){
 const sample=createMotionSample(p,true);
 const original=sample(0,0).mask!,target=sample(1,1).mask!;
 assert.equal(original.width,120);assert.equal(original.height,67.5);
 assert.equal(original.rx,0);
 assert.equal(target.width,p.name.startsWith('Inset')?120:67.5);
 assert.equal(target.height,67.5);
 assert.equal(target.rx,p.name.startsWith('Inset')?4.725:33.75);
 assert.equal(target.stroke>0,p.name.startsWith('Badge'));
 assert.deepEqual(sample(0).mask,p.name.startsWith('Return')?target:original);
}
pass('PIP crop, corner radius, stroke and reversed playback');
