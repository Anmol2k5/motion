// Browser DOM smoke with an explicitly fake Adobe host; never host certification.
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=path.resolve(import.meta.dirname,'..'),output=path.join(root,'build/browser-smoke');mkdirSync(output,{recursive:true});
const temp=mkdtempSync(path.join(tmpdir(),'statemotion-browser-'));
const bindingSource=readFileSync(path.join(root,'shared/generated/parameterBindings.ts'),'utf8');
const bindings=[...bindingSource.matchAll(/  \{ logicalId: (.+) \},/g)].map(match=>Function('return ({logicalId:'+match[1]+'})')());
const html=`<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="${pathToFileURL(path.join(root,'src/statemotion/panel/dist/main.css'))}"></head><body><div id="app"></div><pre id="smoke-result"></pre><script>
const bindings=${JSON.stringify(bindings)};
class Folder{constructor(name=''){this.name=name;this.entries=new Map()}async getEntry(name){if(!this.entries.has(name))throw Error('missing');return this.entries.get(name)}async createFolder(name){const folder=new Folder(name);this.entries.set(name,folder);return folder}async createFile(name){const parent=this,file={name,text:'',async read(){return this.text},async write(text){this.text=text},async delete(){parent.entries.delete(name)}};this.entries.set(name,file);return file}async getEntries(){return [...this.entries.values()]}}
const data=new Folder();class PointF{constructor(x,y){this.x=x;this.y=y}}class Color{constructor(red,green,blue,alpha=1){Object.assign(this,{red,green,blue,alpha})}}
const components=[];let commits=0,locked=false;
function makeEffect(){const values=bindings.map(b=>b.nativeType==='POPUP'?b.defaultVal+1:b.nativeType==='POINT'?new PointF(50,50):b.nativeType==='ANGLE'?b.defaultVal*180/Math.PI:b.nativeType==='COLOR'?new Color(1,1,1):b.defaultVal);return {values,getMatchName:async()=> 'AE.io.github.anmol2k5.statemotion.effect',getParamCount:()=>bindings.length,getParam(index){return {displayName:bindings[index].wireName,getStartValue:async()=>({value:{value:values[index]}}),createKeyframe:value=>({value:{value}}),createSetValueAction:key=>{if(!locked)throw Error("Unlocked action creation");return {run:()=>values[index]=key.value.value}}}}}}
const chain={getComponentCount:()=>components.length,getComponentAtIndex:i=>components[i],createAppendComponentAction:effect=>{if(!locked)throw Error("Unlocked add action");return {run:()=>components.push(effect)}},createRemoveComponentAction:effect=>{if(!locked)throw Error("Unlocked remove action");return {run:()=>components.splice(components.indexOf(effect),1)}}};
const tempFrames=new Folder();tempFrames.nativePath='test:/temp';
let position=0,frameCount=0;
const Exporter={async exportSequenceFrame(sequence,time,path,directory,w,h){
 const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
 const ctx=canvas.getContext('2d');ctx.fillStyle=time.ticks==='0'?'red':'blue';ctx.fillRect(0,0,w,h);
 const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg'));
 const file=await tempFrames.createFile(path.slice(directory.length));
 await file.write(await blob.arrayBuffer());frameCount++;return true;
}};
const item={createAddVideoTransitionAction(){throw Error('Not used');},createRemoveVideoTransitionAction(){throw Error('Not used');},getComponentChain:async()=>chain};const audioItem={getComponentChain:async()=>{throw Error('Audio must not be inspected or modified')}};const project={guid:'test-project',getActiveSequence:async()=>({guid:'test',getFrameSize:async()=>({width:1920,height:1080}),getPlayerPosition:async()=>({ticks:String(position)}),getSelection:async()=>({getTrackItems:async()=>[audioItem,item]})}),lockedAccess(callback){if(locked)throw Error("Nested lock");locked=true;try{callback()}finally{locked=false}},executeTransaction(callback){if(!locked)throw Error("Unlocked transaction");const actions=[];callback({addAction(action){actions.push(action);return true}});actions.forEach(action=>action.run());commits++;return true}};
window.require=name=>name==='premierepro'?{Exporter,Project:{getActiveProject:async()=>project},VideoFilterFactory:{createComponent:async()=>makeEffect()},PointF,Color}:name==='uxp'?{storage:{formats:{binary:1},localFileSystem:{getTemporaryFolder:async()=>tempFrames,getDataFolder:async()=>data,getFileForOpening:async()=>null,getFileForSaving:async()=>null}}}:null;
delete window.DOMParser;delete window.structuredClone;
window.addEventListener('error',event=>{document.getElementById('smoke-result').textContent='FAIL '+event.message});
</script><script src="${pathToFileURL(path.join(root,'src/statemotion/panel/dist/main.js'))}"></script><script>
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
(async()=>{try{
for(let i=0;i<100&&!document.querySelector('.sm-card');i++)await wait(30);
if(document.querySelectorAll('.sm-card').length!==105)throw Error('Expected 105 presets');
document.querySelector('[aria-label="Toggle grid/list"]').click();
for(let i=0;i<100&&!document.querySelector('.sm-list');i++)await wait(30);
const card=document.querySelector('.sm-list .sm-card');if(!card)throw Error('Library did not render');const scrub=card.querySelector('.sm-transport input');
card.querySelector('.sm-preview').click();await wait(50);
scrub.value='50';scrub.dispatchEvent(new Event('input',{bubbles:true}));
if(card.querySelector('.sm-playhead').getAttribute('width')!=='60'||commits!==0)throw Error('Preview changed host or failed to seek');
card.querySelector('.sm-transport button').click();
if(scrub.value!=='0'||components.length)throw Error('A endpoint applied a preset');
card.querySelector('.sm-preview').click();
card.click();await wait(80);if(components.length!==1)throw Error('Apply did not add effect');
document.querySelector('[data-tab="inspector"]').click();await wait(80);const scale=document.querySelector('[data-param="transform.scaleX.a"]');if(!scale)throw Error('Inspector missing');scale.value='125.5';scale.dispatchEvent(new Event('change'));await wait(80);
if(components[0].values[bindings.findIndex(b=>b.logicalId==='transform.scaleX.a')]!==125.49999999999999&&Math.abs(components[0].values[bindings.findIndex(b=>b.logicalId==='transform.scaleX.a')]-125.5)>1e-8)throw Error('Canonical edit did not reach host seam');
if(!document.querySelector('.sm-curve-path'))throw Error('Curve SVG absent');
const live=document.querySelector('[data-action="live"]'),image=document.querySelector('.sm-live-image');
live.click();
async function waitForFrame(previous){
 for(let i=0;i<100;i++){
  if(image.src&&image.src!==previous&&image.complete&&image.naturalWidth===640)return image.src;
  await wait(20);
 }
 throw Error('Live frame unavailable');
}
const firstFrame=await waitForFrame('');
position=1;
await waitForFrame(firstFrame);
if(tempFrames.entries.size)throw Error('Uncollected temporary frames');
const overshoot=document.querySelector('[aria-label="Overshoot percent"]');
const beforeOvershoot=frameCount;
overshoot.value='25';overshoot.dispatchEvent(new Event('change'));
for(let i=0;i<100&&frameCount===beforeOvershoot;i++)await wait(20);
if(components[0].values[bindings.findIndex(b=>b.logicalId==='transition.overshoot')]!==25||frameCount<=beforeOvershoot)throw Error('Live preview did not refresh after overshoot');
live.click();
const stage=document.querySelector('.sm-stage');
const initialTransform=stage.querySelector('.sm-subject').getAttribute('transform');
const transport=document.querySelectorAll('.sm-playback button');
transport[3].click();
if(stage.querySelector('.sm-subject').getAttribute('transform')===initialTransform)throw Error('Preview did not change states');
// Canvas scaling/rotation and cancellation reach the same actual adapter/host seam.
const stateA=transport[2];stateA.click();
const stageRect=stage.getBoundingClientRect(),fit=Math.min(stageRect.width/320,stageRect.height/180);
const nativeIndex=id=>bindings.findIndex(b=>b.logicalId===id);
const point=components[0].values[nativeIndex('transform.position.a')];
const px=stageRect.x+(stageRect.width-320*fit)/2+point.x/100*320*fit;
const py=stageRect.y+(stageRect.height-180*fit)/2+point.y/100*180*fit;
const dispatch=(target,type,x,y)=>{const e=new MouseEvent(type,{bubbles:true,button:0,clientX:x,clientY:y});target.dispatchEvent(e);return e};
const oldX=components[0].values[nativeIndex('transform.scaleX.a')],oldY=components[0].values[nativeIndex('transform.scaleY.a')],beforeScale=commits;
document.querySelector('[data-canvas-tool="scale"]').click();
const scaleStart=dispatch(stage,'mousedown',px+30*fit,py);dispatch(document,'mousemove',px+45*fit,py);
if(commits!==beforeScale)throw Error('Preview committed before mouseup');
const scaleEnd=dispatch(document,'mouseup',px+45*fit,py);await wait(100);
// MouseEvent may quantize CSS coordinates to integers. Derive expected geometry
// from the actual DOM events, not an impossible fractional click.
const factor=Math.hypot(scaleEnd.clientX-px,scaleEnd.clientY-py)/Math.hypot(scaleStart.clientX-px,scaleStart.clientY-py);
if(Math.abs(components[0].values[nativeIndex('transform.scaleX.a')]-oldX*factor)>1e-5||Math.abs(components[0].values[nativeIndex('transform.scaleY.a')]-oldY*factor)>1e-5||commits!==beforeScale+1)throw Error('Canvas scaling failed');
const oldRotation=components[0].values[nativeIndex('transform.rotation.a')];
document.querySelector('[data-canvas-tool="rotate"]').click();
const rotateStart=dispatch(stage,'mousedown',px+30*fit,py);
const rotateEnd=dispatch(document,'mouseup',px,py+30*fit);await wait(100);
const rad=Math.atan2(rotateEnd.clientY-py,rotateEnd.clientX-px)-Math.atan2(rotateStart.clientY-py,rotateStart.clientX-px);
const degrees=Math.atan2(Math.sin(rad),Math.cos(rad))*180/Math.PI;
if(Math.abs(components[0].values[nativeIndex('transform.rotation.a')]-oldRotation-degrees)>1e-5)throw Error('Canvas rotation failed');
const oldPos=components[0].values[nativeIndex('transform.position.a')];
document.querySelector('[data-canvas-tool="move"]').click();
dispatch(stage,'mousedown',px,py);dispatch(document,'mousemove',px+10*fit,py);
document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));dispatch(document,'mouseup',px+10*fit,py);await wait(50);
if(components[0].values[nativeIndex('transform.position.a')]!==oldPos)throw Error('Cancelled Canvas gesture reached host');
document.querySelector('[data-action="copy"]').click();await wait(80);
if(!document.body.textContent.includes('Settings held'))throw Error('Could not copy state');
document.querySelector('[data-action="paste-A → B"]').click();await wait(100);
if(Math.abs(components[0].values[bindings.findIndex(b=>b.logicalId==='transform.scaleX.b')]-oldX*factor)>1e-5)throw Error('State paste failed');
document.querySelector('[data-tab="manage"]').click();await wait(80);if(!document.querySelector('[data-action="import"]'))throw Error('Manage did not render');
document.querySelector('[data-tab="license"]').click();await wait(30);
if(!document.body.textContent.includes('Native activation helper not connected')||document.querySelector('[data-license-action="activate"]'))throw Error('Unconfigured license view must not pretend to activate');

// Commercial panel routing: opening the keyframe catalogue must not apply
// the StateMotion effect, and selecting a card must reach Timeline review.
if(document.querySelector('[data-tab="timeline"]')){
 const beforeKeys=commits,componentCount=components.length;
 document.querySelector('[data-tab="library"]').click();await wait(80);
 document.querySelector('[data-mode="keys"]').click();await wait(80);
 if(document.querySelectorAll('.sm-card').length!==57)throw Error('Expected 57 native keyframe candidates');
 document.querySelector('.sm-card').click();await wait(100);
 if(document.querySelector('[data-tab="timeline"]').getAttribute('aria-selected')!=='true'||!document.querySelector('.sm-native-bake'))throw Error('Native candidate did not open reviewed Timeline');
 if(commits!==beforeKeys||components.length!==componentCount||!document.querySelector('[data-action="native-bake-apply"]').disabled)throw Error('Native candidate selection bypassed review or affected host');
 document.querySelector('[data-tab="curves"]').click();await wait(80);
 document.querySelector('[data-action="curve-copy"]').click();
 const originalCurve=document.querySelector('[aria-label="Curve document JSON"]').value;
 document.querySelector('[data-action="curve-add"]').click();
 document.querySelector('[data-action="curve-copy"]').click();
 const editedCurve=document.querySelector('[aria-label="Curve document JSON"]').value;
 if(JSON.parse(editedCurve).knots.length!==JSON.parse(originalCurve).knots.length+1)throw Error('Graph point edit did not change document');
 document.querySelector('[data-action="curve-undo"]').click();document.querySelector('[data-action="curve-copy"]').click();
 if(document.querySelector('[aria-label="Curve document JSON"]').value!==originalCurve)throw Error('Graph undo did not restore original curve');
 document.querySelector('[data-action="curve-redo"]').click();
 document.querySelector('[data-tab="timeline"]').click();await wait(80);
 document.querySelector('[data-tab="curves"]').click();await wait(80);
 document.querySelector('[data-action="curve-copy"]').click();
 if(document.querySelector('[aria-label="Curve document JSON"]').value!==editedCurve)throw Error('Graph edit did not survive tab navigation');
 if(commits!==beforeKeys)throw Error('Unreviewed graph edit affected native host');
 document.querySelector('[data-tab="library"]').click();await wait(80);
 document.querySelector('[data-mode="effect"]').click();await wait(80);
 if(document.querySelectorAll('.sm-card').length!==105)throw Error('Original effect library missing after keyframe mode');
}
document.querySelector('[data-tab="inspector"]').click();await wait(80);
const result=document.getElementById('smoke-result');result.textContent='PASS fake-host browser: locked preset apply, canonical write, scale/rotation/stop gestures, sampled sequence, license availability, graph and keyframe review routing';result.dataset.status='passed';
}catch(error){document.getElementById('smoke-result').textContent='FAIL '+error.message}})();
</script></body></html>`;
const file=path.join(temp,'smoke.html');writeFileSync(file,html);
const server=createServer((request,response)=>{
 if(request.url==='/smoke.html'){response.setHeader('Content-Type','text/html');response.end(html.replaceAll(pathToFileURL(path.join(root,'src/statemotion/panel/dist/main.css')).href,'/main.css').replaceAll(pathToFileURL(path.join(root,'src/statemotion/panel/dist/main.js')).href,'/main.js'));}
 else if(request.url==='/main.js'||request.url==='/main.css'){response.setHeader('Content-Type',request.url.endsWith('.js')?'application/javascript':'text/css');response.end(readFileSync(path.join(root,'src/statemotion/panel/dist',request.url.slice(1))));}
 else{response.writeHead(404);response.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const pageUrl='http://127.0.0.1:'+server.address().port+'/smoke.html';
const browser=spawn(process.env.CHROMIUM||'chromium',['--headless','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--disable-background-networking','--no-first-run','--remote-debugging-port=0','--user-data-dir='+path.join(temp,'profile'),'about:blank'],{env:{...process.env,XDG_CACHE_HOME:path.join(temp,'cache')},stdio:['ignore','ignore','pipe']});
let stderr='',socket;
try{
 const endpoint=await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('Chromium startup timeout')),15000);
  browser.on('error',error=>{clearTimeout(timer);reject(error);});
  browser.stderr.on('data',chunk=>{stderr+=chunk;const match=stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);if(match){clearTimeout(timer);resolve(match[1]);}});
 });
 socket=new WebSocket(endpoint);await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
 let sequence=0;const pending=new Map();
 socket.addEventListener('message',event=>{const message=JSON.parse(event.data);if(message.id){const waiter=pending.get(message.id);if(waiter){pending.delete(message.id);message.error?waiter.reject(Error(message.error.message)):waiter.resolve(message.result);}}});
 const command=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));});
 const {targetId}=await command('Target.createTarget',{url:'about:blank'});
 const {sessionId}=await command('Target.attachToTarget',{targetId,flatten:true});
 await command('Emulation.setDeviceMetricsOverride',{width:420,height:900,deviceScaleFactor:1,mobile:false},sessionId);
 await command('Page.enable',{},sessionId);
 // Wait for the fixture document before installing the asynchronous smoke
 // poll. Otherwise Chromium may discard the initial blank JS context.
 await command('Page.navigate',{url:pageUrl},sessionId);
 for(let i=0;i<150;i++){
  const page=await command('Runtime.evaluate',{expression:"!!document.getElementById('smoke-result')",returnByValue:true},sessionId);
  if(page.result?.value)break;
  if(i===149)throw Error('Smoke fixture did not load');
  await new Promise(resolve=>setTimeout(resolve,30));
 }
 const result=await command('Runtime.evaluate',{expression:`new Promise(resolve=>{const poll=()=>{const status=document.getElementById('smoke-result');if(status?.dataset.status==='passed'||status?.textContent.startsWith('FAIL'))resolve({status:status.dataset.status,text:status.textContent,html:document.documentElement.outerHTML});else setTimeout(poll,50)};poll();setTimeout(()=>resolve({status:'timeout',text:document.body?.textContent,html:document.documentElement.outerHTML}),10000)})`,awaitPromise:true,returnByValue:true},sessionId);
 const report=result.result?.value;writeFileSync(path.join(output,'dom.html'),report?.html??JSON.stringify(result));
 if(report?.status!=='passed')throw Error('Browser smoke failed: '+report?.text);
 const screenshot=await command('Page.captureScreenshot',{format:'png'},sessionId);writeFileSync(path.join(output,'inspector.png'),Buffer.from(screenshot.data,'base64'));
 await command('Emulation.setDeviceMetricsOverride',{width:280,height:700,deviceScaleFactor:1,mobile:false},sessionId);
 await command('Runtime.evaluate',{expression:`document.querySelector('[data-tab="license"]').click()`},sessionId);
 const licenseReport=await command('Runtime.evaluate',{expression:`new Promise(resolve=>{let attempts=0;const poll=()=>{if(document.querySelector('.sm-license'))resolve({overflow:document.getElementById('app').scrollWidth>innerWidth,visible:document.querySelector('.sm-license').textContent.includes('not connected')});else if(attempts++>100)resolve({visible:false});else setTimeout(poll,20)};poll()})`,awaitPromise:true,returnByValue:true},sessionId);
 if(!licenseReport.result.value?.visible||licenseReport.result.value.overflow)throw Error('Narrow license view failed');
 const licenseScreenshot=await command('Page.captureScreenshot',{format:'png'},sessionId);writeFileSync(path.join(output,'license-narrow.png'),Buffer.from(licenseScreenshot.data,'base64'));
 console.log('PASS actual Chromium DOM with fake Adobe host; screenshot: '+path.join(output,'inspector.png'));
 await command('Emulation.setDeviceMetricsOverride',{width:660,height:760,deviceScaleFactor:1,mobile:false},sessionId);
 await command('Runtime.evaluate',{expression:`document.querySelector('[data-tab="library"]').click()`},sessionId);
 await command('Runtime.evaluate',{expression:`new Promise(resolve=>{let tries=0;const poll=()=>{if(document.querySelector('.sm-list'))document.querySelector('[aria-label="Toggle grid/list"]').click();if(document.querySelector('.sm-grid')||tries++>100)resolve();else setTimeout(poll,20)};poll()})`,awaitPromise:true},sessionId);
 const library=await command('Page.captureScreenshot',{format:'png'},sessionId);
 writeFileSync(path.join(output,'presets.png'),Buffer.from(library.data,'base64'));
 // Responsive QA intentionally uses the real bundle in Chromium but a fake
 // Adobe API. Record measurements and screenshots, never declare UXP certified.
 if(process.argv.includes('--layout-matrix')){
  const widths=[260,320,360,420,480,640,775,900,1200];
  const matrix=[];
  const tabs=(await command('Runtime.evaluate',{expression:`[...document.querySelectorAll('.sm-tabs [data-tab]')].map(t=>t.dataset.tab)`,returnByValue:true},sessionId)).result.value;
  if(!tabs?.includes('library')||!tabs?.includes('inspector'))throw Error('Layout matrix: required production views missing');
  for(const width of widths){
   await command('Emulation.setDeviceMetricsOverride',{width,height:760,deviceScaleFactor:1,mobile:false},sessionId);
   for(const tab of tabs){
    // URL, paths and selectors are local controlled fixture data; pass the
    // literal test tab identity as a safely serialized JSON string.
    const expression=`(async()=>{
     const tab=${JSON.stringify(tab)}, button=[...document.querySelectorAll('[data-tab]')].find(e=>e.dataset.tab===tab);
     button.click();
     for(let attempt=0;attempt<50;attempt++){
      const active=[...document.querySelectorAll('[data-tab]')].find(e=>e.dataset.tab===tab&&e.getAttribute('aria-selected')==='true');
      if(active)break;
      await new Promise(r=>setTimeout(r,20));
     }
     await new Promise(r=>setTimeout(r,80));
     const app=document.getElementById('app'), active=[...document.querySelectorAll('[data-tab]')].find(e=>e.dataset.tab===tab&&e.getAttribute('aria-selected')==='true');
     const rows=[...app.querySelectorAll('.sm-tabs,.sm-view,.sm-license')].filter(e=>e.getClientRects().length).map(e=>({
      classes:e.className, clientWidth:e.clientWidth, scrollWidth:e.scrollWidth, overflow:e.scrollWidth>e.clientWidth+1
     }));
     // Buttons must remain keyboard/navigation reachable. A horizontally
     // scrolling navbar is valid if the hidden tabs can be scrolled to; a
     // clipped overflow:hidden navbar is not. Track widths & measured bounds.
     const nav=app.querySelector('.sm-tabs'), navRect=nav?.getBoundingClientRect(), navOverflow=nav?getComputedStyle(nav).overflowX:null;
     const clippedTabs=nav?[...nav.querySelectorAll('[data-tab]')].filter(e=>{
      const rect=e.getBoundingClientRect();
      return rect.right>navRect.right+1||rect.left<navRect.left-1;
     }).map(e=>e.dataset.tab):[];
     const unreachableTabs=clippedTabs.length>0&&!['auto','scroll'].includes(navOverflow);
     return {width:innerWidth,tab,selected:!!active,rootClientWidth:app.clientWidth,rootScrollWidth:app.scrollWidth,
      navOverflow,clippedTabs,unreachableTabs,rows,
      pass:!!active&&app.scrollWidth<=innerWidth+1&&!unreachableTabs&&rows.every(r=>!r.overflow||(r.classes.includes('sm-tabs')&&['auto','scroll'].includes(navOverflow)))};
    })()`;
    const receipt=(await command('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true},sessionId)).result.value;
    if(!receipt)throw Error('No layout result for '+tab+' at '+width);
    const name='layout-'+width+'-'+tab.replace(/[^a-z0-9_-]/gi,'_')+'.png';
    const shot=await command('Page.captureScreenshot',{format:'png'},sessionId);
    writeFileSync(path.join(output,name),Buffer.from(shot.data,'base64'));
    matrix.push({...receipt,screenshot:name});
   }
  }
  const failures=matrix.filter(r=>!r.pass).map(r=>({width:r.width,tab:r.tab,rows:r.rows.filter(x=>x.overflow),unreachableTabs:r.unreachableTabs,rootScrollWidth:r.rootScrollWidth}));
  writeFileSync(path.join(output,'layout-matrix.json'),JSON.stringify({scope:'CHROMIUM_FAKE_ADOBE_HOST_ONLY',widths,tests:matrix.length,failures,results:matrix},null,2));
  console.log('LAYOUT MATRIX '+(matrix.length-failures.length)+'/'+matrix.length+' passed; '+failures.length+' clipped/overflow/missing views');
  if(failures.length)throw Error('Responsive layout matrix failed; inspect layout-matrix.json');
 }
}finally{server.close();writeFileSync(path.join(output,'browser.log'),stderr);if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify({id:9999999,method:'Browser.close'}));await new Promise(resolve=>{if(browser.exitCode!==null)resolve();else{browser.once('exit',resolve);setTimeout(()=>{browser.kill('SIGTERM');resolve();},5000).unref();}});socket?.close();try{if(path.dirname(realpathSync(temp))!==realpathSync(tmpdir())||!path.basename(temp).startsWith('statemotion-browser-'))throw Error('Refusing to remove unexpected browser fixture profile');rmSync(temp,{recursive:true,force:true,maxRetries:12,retryDelay:250});}catch(error){const message=String(error.message??error);console.error('Browser fixture cleanup failed: '+message);writeFileSync(path.join(output,'cleanup-failure.txt'),message);process.exitCode=1;}}
