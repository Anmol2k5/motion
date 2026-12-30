// SDK-free preset quality gate. Execute with Node >=24 and a C++17 compiler:
// node --experimental-transform-types tools/quality/verify-presets.ts
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { deflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { BUNDLED_PRESETS } from '../../src/statemotion/panel/src/starter/bundledPresets.ts';
import { deserializePreset, validatePreset, serializePreset, type ParameterValue } from '../../src/statemotion/panel/src/domain/presetSchema.ts';
import { canonicalDefault } from '../../src/statemotion/panel/src/domain/parameterValues.ts';
import { toNative } from '../../src/statemotion/panel/src/host/valueConversion.ts';
import { getBinding, LOGICAL_IDS, SCHEMA_VERSION, BINDING_REVISION, PARAMETER_COUNT } from '../../shared/generated/parameterBindings.ts';
import { evaluateProgress, type ProgressInput } from '../../src/statemotion/progress/progressEngine.ts';

const root=path.resolve(import.meta.dirname,'../..');
const diskDir=path.join(root,'src/statemotion/panel/presets/bundled');
const diskNames=readdirSync(diskDir).filter(p=>p.endsWith('.stmpreset')).sort();
assert.ok(BUNDLED_PRESETS.length>=105,'Expected all 105 shipped presets');
assert.deepEqual(diskNames,BUNDLED_PRESETS.map(p=>p.presetId+'.stmpreset').sort(),'Disk preset set and generated panel library diverged');
assert.equal(new Set(BUNDLED_PRESETS.map(p=>p.presetId)).size,BUNDLED_PRESETS.length,'duplicate preset IDs');
assert.equal(new Set(BUNDLED_PRESETS.map(p=>p.name)).size,BUNDLED_PRESETS.length,'duplicate preset names');
const ids=new Set(LOGICAL_IDS.filter(id=>getBinding(id)?.stateOwnership!=='metadata'));
const used=new Set<string>();
const footageIndex=process.argv.indexOf('--footage');
const footage=footageIndex<0?undefined:process.argv[footageIndex+1];
if(footageIndex>=0)assert.ok(footage,'--footage needs a video file');
const capture=process.argv.includes('--panel-writes')?JSON.parse(readFileSync(path.join(root,'build/ui-parity-one-tap/native-writes.json'),'utf8')):undefined;
if(capture){
  const browser=JSON.parse(readFileSync(path.join(root,'build/ui-parity-one-tap/report.json'),'utf8'));
  assert.ok(browser.passed&&!browser.cleanupFailure&&browser.checks.some((check:any)=>check.pass&&check.undoRedoCycles===BUNDLED_PRESETS.length),'Run the full Chromium fixture first');
  assert.deepEqual(browser.assets,capture.assets);
  for(const name of ['main.js','main.css']){
    const bytes=readFileSync(path.join(root,'src/statemotion/panel/dist',name));
    assert.equal(capture.assets[name].sha256,createHash('sha256').update(bytes).digest('hex'),'Stale panel capture');
  }
  assert.deepEqual(Object.keys(capture.writes).sort(),BUNDLED_PRESETS.map(p=>p.presetId).sort());
}
type Point={x:number,y:number};
const finite=(v:unknown):number=>{assert.ok(typeof v==='number'&&Number.isFinite(v));return v;};
const fmt=(value:unknown)=>finite(value).toPrecision(17);

// Original four contexts remain unchanged. Additional 25/30/50/59.94 tests
// include odd extents and different source and output aspect ratios.
const contexts=[
  [48,30,48,30,1,24,2],
  [40,56,40,56,1001,30000,24],
  [64,36,44,36,1,60,210],
  [48,48,23,36,1001,24000,84],
  [36,64,36,64,1,25,125],
  [36,45,48,27,1,30,150],
  [63,27,45,27,1,50,25],
  [64,36,35,63,1001,60000,90],
];
function presetCode(p:typeof BUNDLED_PRESETS[number]):string {
  function value(id:string):ParameterValue {
    used.add(id);
    assert.ok(ids.has(id),'No binding for '+id);
    const value=p.parameters[id]??canonicalDefault(id);
    assert.ok(value!==undefined,'Missing canonical default: '+id);
    return value;
  }
  function wire(id:string) {
    const expected=toNative(id,value(id),getBinding(id)!);
    if(!capture)return expected;
    const actual=capture.writes[p.presetId][id];
    if(typeof expected==='string'){
      const [red,green,blue]=[1,3,5].map(i=>parseInt(expected.slice(i,i+2),16)/255);
      assert.deepEqual(actual,{red,green,blue,alpha:1},p.presetId+' '+id);
      return expected;
    }
    assert.deepEqual(actual,expected,p.presetId+' '+id);
    return actual;
  }
  if(capture){
    assert.deepEqual(Object.keys(capture.writes[p.presetId]).sort(),[...ids].sort());
    for(const id of ids)wire(id);
  }
  function point(id:string):Point {
    const v=wire(id);
    assert.ok(v&&typeof v==='object'&&'x' in v&&'y' in v,'non-point '+id);
    return {x:finite(v.x),y:finite(v.y)};
  }
  const n=(id:string)=>finite(wire(id));
  const c=(id:string)=>finite(value(id));
  function color(id:string) {
    const s=value(id); assert.ok(typeof s==='string'&&/^#[0-9a-f]{6}$/i.test(s),'invalid color '+id);
    return '{'+[1,3,5].map(i=>fmt(parseInt(s.slice(i,i+2),16)/255)).join(',')+',1.0}';
  }
  function canonical(suffix:'a'|'b') {
    const p=point('transform.position.'+suffix), a=point('transform.anchor.'+suffix);
    return 'sm::native::buildCanonicalState('+[p.x,p.y,n('transform.scaleX.'+suffix),n('transform.scaleY.'+suffix),n('transform.rotation.'+suffix),a.x,a.y,n('transform.opacity.'+suffix)].map(fmt).join(',')+')';
  }
  const fx=(suffix:'a'|'b')=>{
    const which='s.input.effects'+suffix.toUpperCase()+'.';
    // Canonical percent/angle conversions match the current Adobe software
    // adapter; use the real panel converter and native percent function.
    const percent:Record<string,string>={
      'crop.left':'cropLeft','crop.right':'cropRight','crop.top':'cropTop',
      'crop.bottom':'cropBottom','crop.cornerRadius':'cornerRadius',
      'shadow.opacity':'shadowOpacity','glow.amount':'glowAmount',
    };
    const direct:Record<string,string>={
      'shadow.angle':'shadowAngleDeg','shadow.distance':'shadowDistance',
      'shadow.softness':'shadowSoftness','stroke.enabled':'strokeEnabled',
      'stroke.width':'strokeWidth','stroke.gradientAngle':'strokeGradientAngleDeg',
      'glow.enabled':'glowEnabled','glow.radius':'glowRadius',
    };
    let code='';
    for(const [id,name] of Object.entries(percent))code+=which+name+'=sm::native::percentToFraction('+fmt(n(id+'.'+suffix))+');\n';
    for(const [id,name] of Object.entries(direct))code+=which+name+'='+fmt(n(id+'.'+suffix))+';\n';
    code+=which+'strokeColor1='+color('stroke.color1.'+suffix)+';\n';
    code+=which+'strokeColor2='+color('stroke.color2.'+suffix)+';\n';
    return code;
  };
  // Read the actual native defaults/semantics, not RendererTransformState's
  // constructor defaults (notably percent vs canonical normalized units).
  const nativeMode=n('transition.mode'), nativeAlignment=n('transition.alignment'), nativeEasing=n('transition.easing');
  const duration=n('transition.durationSeconds'),delay=n('transition.delaySeconds'),manualWire=n('transition.manualProgress');
  const curve={
    x1:c('transition.curveX1'),y1:c('transition.curveY1'),x2:c('transition.curveX2'),y2:c('transition.curveY2'),
    springFrequency:c('transition.spring.frequency'),springDamping:c('transition.spring.damping'),springInitialVelocity:c('transition.spring.initialVelocity'),
    bounceCount:c('transition.bounce.count'),bounceHeightDecay:c('transition.bounce.heightDecay'),
    bounceTimeDecay:c('transition.bounce.timeDecay'),bounceHangTime:c('transition.bounce.hangTime'),
    anticipation:c('transition.anticipation'),overshoot:c('transition.overshoot'),
  };
  const timingBase={
    transitionDurationSeconds:duration, delaySeconds:delay, manualProgress:c('transition.manualProgress'),
    mode:c('transition.mode'),alignment:c('transition.alignment'),easing:c('transition.easing'),curve,
  };
  const a=canonical('a'),b=canonical('b'),effects=fx('a')+fx('b');
  const gradient=n('stroke.gradientCycleSpeed');
  const blurEnabled=n('motionBlur.enabled')!==0, angle=n('motionBlur.shutterAngle'), samples=n('motionBlur.samples');
  let code='{ Scenario s; s.id='+JSON.stringify(p.presetId)+';\n';
  code+='s.input.a='+a+';\ns.input.b='+b+';\n'+effects;
  code+='s.input.gradientCycleSpeed='+fmt(gradient)+';\n';
  for(const [w,h,sw,sh,step,scale,frames] of contexts) {
    // Integer time ticks including exact timeline endpoints, plus a
    // transition-relevant interior point in long durations.
    const ticks=[...new Set([0,1,Math.floor(frames/4),Math.floor(frames/2),Math.floor(frames*3/4),frames-1,frames].map(f=>f*step))];
    for(const tick of ticks) {
      const t=tick/scale,total=frames*step/scale;
      const progress={...timingBase,visibleElapsedSeconds:t,visibleDurationSeconds:total} as ProgressInput;
      const expected=evaluateProgress(progress); assert.ok(expected.ok);
      const shutter=blurEnabled?step/scale*angle/360:0;
      const sampleCount=shutter>0&&samples>1?Math.min(64,Math.max(2,samples)):1;
      const expectedSamples=Array.from({length:sampleCount},(_,i)=>{
        const offset=sampleCount===1?0:(i/(sampleCount-1)-.5)*shutter;
        const result=evaluateProgress({...progress,visibleElapsedSeconds:t+offset});
        assert.ok(result.ok);
        return fmt(result.result.easedProgress);
      });
      code+='s.variant='+JSON.stringify(w+'x'+h+'/'+sw+'x'+sh+'@'+scale+'/'+step+':'+tick+'/'+(frames*step))+';\n';
      code+='s.input.dimensions={'+[w,h,sw,sh].join(',')+'};\n';
      code+='s.input.progress=sm::host::buildProgressInput('+[tick,frames*step,scale].join(',')+',sm::native::modeFromPopup('+nativeMode+',sm::ids::kBindingRevision),sm::native::alignmentFromPopup('+nativeAlignment+',sm::ids::kBindingRevision),'+[duration,delay,manualWire].map(fmt).join(',')+',static_cast<sm::EasingMode>(sm::native::popupValue('+nativeEasing+',7,sm::ids::kBindingRevision)),{'+Object.values(curve).map(fmt).join(',')+'});\n';
      code+='s.input.shutterSeconds='+fmt(shutter)+'; s.input.sampleCount='+sampleCount+';\n';
      code+='s.linear='+fmt(expected.result.linearProgress)+'; s.eased='+fmt(expected.result.easedProgress)+'; s.sampledEased={'+expectedSamples.join(',')+'}; scenarios.push_back(s);\n';
    }
  }
  return code+'}\n';
}

let code='', calls='';
for(const p of BUNDLED_PRESETS) {
  const checked=validatePreset(p); assert.ok(checked.ok,p.presetId+': '+checked.errors.join('; '));
  const raw=readFileSync(path.join(diskDir,p.presetId+'.stmpreset'),'utf8');
  // Reject stale on-disk data even when it could be migrated.
  const exact=validatePreset(JSON.parse(raw)); assert.ok(exact.ok,'Invalid shipped JSON '+p.presetId);
  assert.deepEqual(deserializePreset(raw),p,'Shipped JSON/TS preset mismatch '+p.presetId);
  assert.equal(serializePreset(deserializePreset(serializePreset(p))),serializePreset(p),'unstable preset round-trip');
  // Avoid a single very large function exhausting compilers in CI.
  const fn='generate'+BUNDLED_PRESETS.indexOf(p);
  code+='void '+fn+'(std::vector<Scenario>& scenarios)'+presetCode(p);
  calls+=fn+'(scenarios);\n';
}
assert.deepEqual([...used].sort(),[...ids].sort(),'Native render fixture mappings must explicitly cover all nonmetadata contract IDs; extend harness for new revisions');
code+='inline std::vector<Scenario> makeScenarios(){std::vector<Scenario> scenarios;\n'+calls+'return scenarios;}\n';

// Minimal lossless P6->PNG conversion for the generated visual evidence;
// standard Node zlib only, no image library or extra package dependencies.
function pngFromPpm(bytes:Buffer):{png:Buffer,width:number,height:number}{
  const header=bytes.toString('ascii',0,64).match(/^P6\n(\d+) (\d+)\n255\n/);
  assert.ok(header,'invalid generated PPM header');
  const width=Number(header[1]),height=Number(header[2]);assert.ok(width>0&&height>0);
  const rgb=bytes.subarray(header[0].length);assert.equal(rgb.length,width*height*3);
  const crc32=(b:Buffer)=>{let c=0xffffffff;for(const v of b){c^=v;for(let k=0;k<8;++k)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;};
  function chunk(type:string,data:Buffer){
    const tag=Buffer.concat([Buffer.from(type,'ascii'),data]);
    const len=Buffer.alloc(4),crc=Buffer.alloc(4);len.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(tag));
    return Buffer.concat([len,tag,crc]);
  }
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(width,0);ihdr.writeUInt32BE(height,4);ihdr[8]=8;ihdr[9]=2;
  const rowBytes=width*3,filtered=Buffer.alloc((rowBytes+1)*height);
  for(let y=0;y<height;++y)rgb.copy(filtered,y*(rowBytes+1)+1,y*rowBytes,(y+1)*rowBytes);
  return {width,height,png:Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),
    chunk('IHDR',ihdr),chunk('IDAT',deflateSync(filtered)),chunk('IEND',Buffer.alloc(0))])};
}

const temp=mkdtempSync(path.join(os.tmpdir(),'statemotion-quality-'));
try {
  writeFileSync(path.join(temp,'preset_quality_fixtures.hpp'),code);
  const binary=path.join(temp,'preset-quality'+(process.platform==='win32'?'.exe':''));
  const includes=['-std=c++17','-pthread','-I',temp,'-I','src/statemotion/renderer','-I','src/statemotion/progress','-I','src/statemotion/adobe','-I','shared/generated'];
  const sources=['tools/quality/preset-render-oracle.cpp','src/statemotion/renderer/transform_render.cpp',
    'src/statemotion/progress/progress_engine.cpp','src/statemotion/progress/easing.cpp'];
  const objects:string[]=[];
  const build=(args:string[])=>{
    const result=spawnSync(process.env.CXX||'g++',args,{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024});
    if(result.status!==0)throw Error('CPU oracle compilation failed: '+(result.error?.message??'')+'\n'+result.stderr);
  };
  for(const [i,source] of sources.entries()){
    const object=path.join(temp,i+'.o');
    // Generated fixture construction is large; no need for expensive compiler
    // optimization. Actual production per-pixel renderer remains optimized.
    build([...includes,i===0?'-O0':'-O2','-c',source,'-o',object]);objects.push(object);
  }
  build([...objects,'-pthread','-o',binary]);
  const ppmPath=path.join(temp,'preset-contact-sheet.ppm');
  // Relative output name avoids narrowing an arbitrary Unicode Windows user
  // temp path through the native program's argv/standard file open.
  const video=process.argv.includes('--soft-exit-video');
  const media=(args:string[])=>{
    const r=spawnSync('ffmpeg',['-v','error','-nostdin',...args],{cwd:temp,encoding:'utf8'});
    assert.equal(r.status,0,r.error?.message??r.stderr);
  };
  if(footage){
    assert.ok(!video,'Use --footage and --soft-exit-video separately');
    media(['-i',path.resolve(footage),'-an','-vf','fps=2,scale=160:90','-frames:v','7','-pix_fmt','rgb24','-f','rawvideo','source.rgb']);
  }
  const run=spawnSync(binary,[path.basename(ppmPath),...(video?['soft-exit']:footage?['footage']:[])],{cwd:temp,encoding:'utf8',maxBuffer:16*1024*1024});
  if(run.status!==0)throw Error('CPU oracle failed:\n'+run.stdout+'\n'+run.stderr);
  let decodedVideo;
  if(footage){
    const raw=readFileSync(path.join(temp,'render.rgba'));
    assert.equal(raw.length,160*90*4*7*BUNDLED_PRESETS.length);
    media(['-f','rawvideo','-pixel_format','rgba','-video_size','160x90','-framerate','2','-i','render.rgba','-c:v','ffv1','proof.mkv']);
    media(['-i','proof.mkv','-pix_fmt','rgba','-f','rawvideo','roundtrip.rgba']);
    assert.ok(raw.equals(readFileSync(path.join(temp,'roundtrip.rgba'))),'FFV1 RGBA round trip mismatch');
    decodedVideo={width:160,height:90,framesPerPreset:7,frames:raw.length/(160*90*4),codec:'FFV1',exactRoundTrip:true,
      sourceSamplesSha256:createHash('sha256').update(readFileSync(path.join(temp,'source.rgb'))).digest('hex'),
      renderedSha256:createHash('sha256').update(raw).digest('hex')};
  }
  const rows=run.stdout.trim().split('\n').filter(l=>l.includes('\t')).map(line=>{
    const [presetId,frames,visible,maxAlpha,maxPixelError,maxProgressError]=line.split('\t');
    return {presetId,frames:Number(frames),visibleFrames:Number(visible),maxAlpha:Number(maxAlpha),maxPixelError:Number(maxPixelError),maxProgressError:Number(maxProgressError)};
  });
  assert.deepEqual(rows.map(r=>r.presetId).sort(),BUNDLED_PRESETS.map(p=>p.presetId).sort());
  assert.ok(rows.every(r=>Number.isInteger(r.frames)&&r.frames>0&&r.visibleFrames>0));
  const ppm=readFileSync(ppmPath);
  const contact=pngFromPpm(ppm);
  if(process.argv.includes('--compare-rgb')){
    const expected=JSON.parse(readFileSync(path.join(root,'tools/quality/linux-rgb.json'),'utf8'));
    const stride=contact.width*3, rgb=ppm.subarray(-stride*contact.height);
    const actual=Object.fromEntries(rows.map(({presetId},i)=>[presetId,
      createHash('sha256').update(rgb.subarray(i*38*stride,(i*38+36)*stride)).digest('hex')]));
    assert.deepEqual(actual,expected,'Synthetic contact strips changed. Inspect affected preset IDs before updating the reference.');
  }
  assert.equal(contact.width,328);assert.equal(contact.height,rows.length*38-2);
  const report={decodedVideo,simulatedPanelChecks:capture?ids.size*rows.length:undefined,scope:'SDK-free actual production C++ CPU renderer and TS/native progress parity; synthetic reference frames plus optional decoded footage, no Premiere or AME host validation',
    schemaVersion:SCHEMA_VERSION,bindingRevision:BINDING_REVISION,parameterCount:PARAMETER_COUNT,
    contexts:contexts.map(([width,height,sourceWidth,sourceHeight,step,scale,frames])=>({width,height,sourceWidth,sourceHeight,step,scale,frames})),
    presetCount:rows.length,renderScenarios:rows.reduce((a,b)=>a+b.frames,0),results:rows,
    contactSheet:{file:'preset-contact-sheet.png',sha256:createHash('sha256').update(contact.png).digest('hex'),
      width:contact.width,height:contact.height,sourceDimensions:[44,36],outputDimensions:[64,36],fps:60,clipFrames:210,sampleFrames:[0,52,105,157,210],
      rows:rows.map((r,row)=>({presetId:r.presetId,y:row*38,height:36})),note:'Actual synthetic CPU pixels composited over checkerboard; row mapping by preset ID, not a native Premiere screenshot'}};
  const reportDir=path.join(root,'build/quality');mkdirSync(reportDir,{recursive:true});
  writeFileSync(path.join(reportDir,'preset-contact-sheet.png'),contact.png);
  writeFileSync(path.join(reportDir,'preset-render-report.json'),JSON.stringify(report,null,2)+'\n');
  const gates=['previewAccuracy','oneClick','effectInsertion','stateA','stateB','intermediate','durationAndAlignment','endpoint','undoRedo','saveReopen','export','audioPreserved'];
  const csv=(fields:unknown[])=>fields.map(field=>'"'+String(field).replaceAll('"','""')+'"').join(',');
  const matrix=[csv(['presetId','name','CPU.frames','CPU.visible','CPU.maxRGBAError','CPU.maxProgressError','CPU.visualRow','CPU.result',...gates.map(g=>'Premiere.'+g),'Premiere.evidence'])];
  for (const [index,row] of rows.entries()) {
    const preset=BUNDLED_PRESETS.find(p=>p.presetId===row.presetId)!;
    assert.ok(row.maxPixelError<=1e-6&&row.maxProgressError<1e-6,'invalid numeric regression result');
    matrix.push(csv([row.presetId,preset.name,row.frames,row.visibleFrames,row.maxPixelError,row.maxProgressError,index+1,'PASS',...gates.map(()=>'UNTESTED'),'']));
  }
  writeFileSync(path.join(reportDir,'preset-acceptance.csv'),matrix.join('\r\n')+'\r\n');
  const escape=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const visualRows=rows.map((r,i)=>{
    const p=BUNDLED_PRESETS.find(p=>p.presetId===r.presetId)!;
    return `<tr><td>${i+1}</td><th scope="row">${escape(p.name)}<small>${escape(p.category)}</small></th>
      <td><div class="frames" style="background-position:0 -${38*i}px"></div></td>
      <td>${r.visibleFrames} / ${r.frames}</td><td>${r.maxPixelError.toExponential(3)}</td><td>${r.maxProgressError.toExponential(3)}</td></tr>`;
  }).join('\n');
  const html=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>StateMotion preset checks</title><style>
  body{background:#15161a;color:#eef0f6;font:15px system-ui;margin:3vw auto;width:min(94vw,1080px)}
  h1{margin:0 0 12px}p{line-height:1.55;max-width:82ch;color:#c2c7d4}
  table{border-collapse:collapse;white-space:nowrap;font-variant-numeric:tabular-nums;width:100%;font-size:14px}
  td,th{text-align:left;padding:9px 12px;border-bottom:1px solid #343641}
  td:first-child,small{color:#a8acc0}small{display:block;font-weight:normal}
  .frames{width:328px;height:36px;background-image:url(data:image/png;base64,${contact.png.toString('base64')})}
  thead th{position:sticky;top:0;background:#303146;color:#dadcff;z-index:1}
  </style><h1>StateMotion · ${rows.length} presets</h1>
  <p>CPU rendering passed for ${report.renderScenarios} samples. All Premiere checks are pending. Each strip shows synthetic footage over a checkerboard, sampled at 60 fps on a 3.5-second timeline. The last column of the strip is the exclusive endpoint.</p>
  <p>Visible counts samples with alpha above 10⁻⁸ across eight contexts. Errors are maximum absolute normalized differences from the direct CPU reference driven by TypeScript timing. The render tolerance is 10⁻⁶.</p>
  <table><thead><tr><th>#</th><th>Preset</th><th>Frames · 0 / 52 / 105 / 157 / 210</th><th>Visible</th><th>RGBA error</th><th>Timing error</th></tr></thead>
  <tbody>${visualRows}</tbody></table></html>`;
  writeFileSync(path.join(reportDir,'preset-visual-review.html'),html);
  if(video){
    const check=spawnSync(process.env.PYTHON||'python3',[path.join(root,'tools/quality/soft-exit-video.py'),temp,reportDir],{stdio:'inherit'});
    if(check.error||check.status!==0)throw Error('Soft Exit evidence failed: '+(check.error?.message??check.status));
  }
  console.log(run.stdout.trim());
  console.log('PASS: report at build/quality/preset-render-report.json');
} finally {rmSync(temp,{recursive:true,force:true});}
