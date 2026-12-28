import assert from 'node:assert/strict';
import {installDom,TestElement} from '../testing/dom.ts';
import {sequenceFrame,SequenceFrameChanged} from '../host/sequenceFrame.ts';
import {livePreview} from './livePreview.ts';

const {container}=installDom();
let ticks='12345',exports=0,deletes=0,fail=false,projectId='project-one',switchDuringExport=false;
const sequence={guid:'one',getPlayerPosition:async()=>({ticks}),getFrameSize:async()=>({width:1920,height:1080})};
const runtime={Project:{getActiveProject:async()=>({guid:projectId,getActiveSequence:async()=>sequence})},
 Exporter:{exportSequenceFrame:async(s:any,t:any,file:string,dir:string,w:number,h:number)=>{
  assert.equal(s,sequence);assert.equal(t.ticks,ticks);assert.ok(file.startsWith(dir));assert.ok(file.endsWith('.jpg'));
  assert.deepEqual([w,h],[640,360]);exports++;if(switchDuringExport)projectId='other-project';return !fail;
 }}};
const storage={formats:{binary:1},localFileSystem:{getTemporaryFolder:async()=>({
 nativePath:'C:/temp',getEntry:async()=>({read:async()=>new Uint8Array([255,216,255,217]).buffer,delete:async()=>{deletes++;}})
})}};
const capture=(key?:string)=>sequenceFrame(key,runtime as never,storage);
const a=await capture();
assert.equal(a?.url,'data:image/jpeg;base64,/9j/2Q==');
assert.equal(await capture(a!.key),null);
ticks='45678';assert.notEqual((await capture(a!.key))?.key,a!.key);
assert.equal(exports,2);assert.equal(deletes,2);
fail=true;await assert.rejects(()=>capture());assert.equal(deletes,3);
fail=false;switchDuringExport=true;await assert.rejects(()=>capture(),SequenceFrameChanged);assert.equal(deletes,4);
switchDuringExport=false;assert.notEqual((await capture(a!.key))?.key,a!.key);assert.equal(deletes,5);

const widget=livePreview(container,()=>{},capture);
const button=(widget.panel as unknown as TestElement).querySelector('button')!;
fail=true;await button.click();assert.equal(button.getAttribute('aria-pressed'),'false');
fail=false;await button.click();assert.equal(button.getAttribute('aria-pressed'),'true');
assert.equal((widget.panel as unknown as TestElement).querySelector('img')!.getAttribute('src'),a!.url);
assert.equal(widget.panel.getAttribute('data-preview-source'),'sequence');
assert.equal((widget.panel as unknown as TestElement).querySelector('.sm-live-source')!.textContent,'Actual sequence frame');
widget.stop();
assert.equal(widget.panel.getAttribute('data-preview-source'),'sample');
assert.equal((widget.panel as unknown as TestElement).querySelector('img')!.style.display,'none');
let finish!:()=>void;
const delayed=livePreview(container,()=>{},()=>new Promise(resolve=>{finish=()=>resolve(a);}));
const root=delayed.panel as unknown as TestElement;
const pending=root.querySelector('button')!.click();assert.equal(root.getAttribute('data-preview-source'),'reading');delayed.stop();finish();await pending;
assert.equal(root.getAttribute('data-preview-source'),'sample');
assert.ok(!root.querySelector('img')!.getAttribute('src'));
console.log('PASS frame export, playhead changes, JPEG cleanup, failure recovery and stale cancellation');
const zoomed=livePreview(container,()=>{},capture);
const zr=zoomed.panel as unknown as TestElement;
const zoom=zr.querySelector('[aria-label="Sequence preview zoom"]')!;
zoom.value='150';await zoom.dispatch('change');
assert.equal(zr.querySelector('img')!.style.width,'150%');
await zr.querySelector('[aria-label="Fit sequence preview"]')!.click();
assert.equal(zr.querySelector('img')!.style.width,'100%');
const backdrop=zr.querySelector('[aria-label="Sequence preview background"]')!;
backdrop.value='light';await backdrop.dispatch('change');
assert.equal(zr.querySelector('.sm-live-viewport')!.getAttribute('data-backdrop'),'light');
