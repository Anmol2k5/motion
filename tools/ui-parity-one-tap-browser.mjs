// Actual Chromium with synthetic Adobe API only; no Premiere certification.
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync,realpathSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import path from 'node:path';
async function main() {
const root=path.resolve(import.meta.dirname,'..'),panel=path.join(root,'src/statemotion/panel'),out=path.join(root,'build/ui-parity-one-tap');
mkdirSync(out,{recursive:true});
const temp=mkdtempSync(path.join(tmpdir(),'sm-one-tap-'));
const bindingSource=readFileSync(path.join(root,'shared/generated/parameterBindings.ts'),'utf8');
const bindings=[...bindingSource.matchAll(/  \{ logicalId: (.+) \},/g)].map(m=>Function('return ({logicalId:'+m[1]+'})')());
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const assets=Object.fromEntries(['main.js','main.css'].map(n=>[n,readFileSync(path.join(panel,'dist',n))]));
function installSyntheticHost(bindings){
 class Folder{constructor(name=''){this.name=name;this.entries=new Map()}async getEntry(name){if(!this.entries.has(name))throw Error('missing');return this.entries.get(name)}async createFolder(name){const child=new Folder(name);this.entries.set(name,child);return child}async createFile(name){const parent=this,file={name,text:'',async read(){return this.text},async write(text){this.text=text},async delete(){parent.entries.delete(name)}};this.entries.set(name,file);return file}async getEntries(){return [...this.entries.values()]}}
 class PointF{constructor(x,y){this.x=x;this.y=y}}
 class Color{constructor(red,green,blue,alpha=1){Object.assign(this,{red,green,blue,alpha})}}
 const observer=new MutationObserver(()=>{
  if(document.querySelectorAll('.sm-card').length===105){
   window.firstLibraryMs=performance.now();
   observer.disconnect();
  }
 });
 observer.observe(document.getElementById('app'),{childList:true,subtree:true});
 const data=new Folder(),stats={commits:0,creates:0,audioReads:0};
 let locked=false,lastActions=[];
 function makeEffect(){const values=bindings.map(b=>b.nativeType==='POPUP'?b.defaultVal+1:b.nativeType==='POINT'?new PointF(50,50):b.nativeType==='ANGLE'?b.defaultVal*180/Math.PI:b.nativeType==='COLOR'?new Color(1,1,1):b.defaultVal);
 return {values,getMatchName:async()=> 'AE.io.github.anmol2k5.statemotion.effect',getParamCount:()=>bindings.length,getParam(index){return {displayName:bindings[index].wireName,getStartValue:async()=>({value:{value:values[index]}}),createKeyframe(value){if(!locked)throw Error('Unlocked keyframe');return {value:{value}}},createSetValueAction(key){if(!locked)throw Error('Unlocked value write');const old=values[index];return {run:()=>values[index]=key.value.value,undo:()=>values[index]=old}}}}}}
 function makeItem(){const components=[];const chain={getComponentCount:()=>components.length,getComponentAtIndex:i=>components[i],createAppendComponentAction(effect){if(!locked)throw Error('Unlocked insertion');return {run:()=>components.push(effect),undo:()=>components.splice(components.indexOf(effect),1)}},createRemoveComponentAction(effect){if(!locked)throw Error('Unlocked removal');const i=components.indexOf(effect);return {run:()=>components.splice(i,1),undo:()=>components.splice(i,0,effect)}}};
 return {components,createAddVideoTransitionAction(){throw Error('Not used')},createRemoveVideoTransitionAction(){throw Error('Not used')},getComponentChain:async()=>chain};}
 let video=makeItem();const audio={getComponentChain:async()=>{stats.audioReads++;throw Error('Audio must not be inspected')}};
 let selected=[audio,video];
 const sequence={guid:'fixture-sequence',getFrameSize:async()=>({width:1920,height:1080}),getPlayerPosition:async()=>({ticks:'0'}),getSelection:async()=>({getTrackItems:async()=>selected})};
 const project={guid:'fixture-project',getActiveSequence:async()=>sequence,lockedAccess(callback){if(locked)throw Error('Nested lock');locked=true;try{callback()}finally{locked=false}},executeTransaction(callback){if(!locked)throw Error('Unlocked transaction');const actions=[];callback({addAction(action){actions.push(action);return true}});actions.forEach(action=>action.run());lastActions=actions;stats.commits++;return true}};
 window.require=name=>name==='premierepro'?{Project:{getActiveProject:async()=>project},VideoFilterFactory:{createComponent:async()=>{stats.creates++;return makeEffect()}},PointF,Color}:name==='uxp'?{storage:{localFileSystem:{getDataFolder:async()=>data}}}:null;
 window.qa={stats,
  undo(){for(const action of [...lastActions].reverse())action.undo()},
  redo(){for(const action of lastActions)action.run()},
  readCreative(){return Object.fromEntries(bindings.filter(b=>b.stateOwnership!=='metadata').map(b=>[b.logicalId,this.nativeValue(b.logicalId)]))},
  get video(){return video},selectAudioOnly(){selected=[audio]},selectLinked(){selected=[audio,video]},freshLinked(){video=makeItem();selected=[audio,video]},nativeValue(id){return video.components[0]?.values[bindings.findIndex(b=>b.logicalId===id)]}};
}
const fixture='<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/main.css"></head><body><div id="app"></div><script>('+installSyntheticHost.toString()+')('+JSON.stringify(bindings)+');</script><script src="/main.js"></script></body></html>';
const server=createServer((req,res)=>{
 const name=req.url?.slice(1);
 if(req.url==='/'){res.setHeader('Content-Type','text/html');res.end(fixture);}
 else if(Object.hasOwn(assets,name??'')){res.setHeader('Content-Type',name.endsWith('.css')?'text/css':'application/javascript');res.end(assets[name]);}
 else {res.statusCode=404;res.end();}
});
let browser,socket,stderr='';
const evidence={scope:'CHROMIUM_SYNTHETIC_ADOBE_HOST_ONLY',assets:Object.fromEntries(Object.entries(assets).map(([name,bytes])=>[name,{bytes:bytes.length,sha256:hash(bytes)}])),checks:[],screenshots:[]};
try {
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const url='http://127.0.0.1:'+server.address().port+'/';
 browser=spawn(process.env.CHROMIUM||'chromium',['--headless','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--disable-background-networking','--no-first-run','--remote-debugging-port=0','--user-data-dir='+path.join(temp,'profile'),'about:blank'],{env:{...process.env,XDG_CACHE_HOME:path.join(temp,'cache')},stdio:['ignore','ignore','pipe']});
 const endpoint=await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('Chromium startup timeout')),15000);
  browser.on('error',error=>{clearTimeout(timer);reject(error);});
  browser.stderr.on('data',chunk=>{stderr+=chunk;const m=stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);if(m){clearTimeout(timer);resolve(m[1]);}});
 });
 socket=new WebSocket(endpoint);
 await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
 let n=0;const pending=new Map();
 socket.addEventListener('message',event=>{const m=JSON.parse(event.data);if(m.id&&pending.has(m.id)){const waiter=pending.get(m.id);pending.delete(m.id);m.error?waiter.reject(Error(m.error.message)):waiter.resolve(m.result);}});
 const cmd=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const id=++n;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));});
 const {targetId}=await cmd('Target.createTarget',{url:'about:blank'});
 const {sessionId}=await cmd('Target.attachToTarget',{targetId,flatten:true});
 await cmd('Page.enable',{},sessionId);
 await cmd('Page.navigate',{url},sessionId);
 let ready=false;
 for(let i=0;i<150&&!ready;i++){
  try{ready=(await cmd('Runtime.evaluate',{expression:'location.href==='+JSON.stringify(url)+'&&document.readyState==="complete"&&!!window.qa',returnByValue:true},sessionId)).result.value===true;}catch(error){if(!/context|navigation/i.test(error.message))throw error;}
  if(!ready)await new Promise(r=>setTimeout(r,40));
 }
 if(!ready)throw Error('Fixture page never reached ready state');
 await cmd('Emulation.setDeviceMetricsOverride',{width:360,height:820,deviceScaleFactor:1,mobile:false},sessionId);
 const evaluate=async code=>{
  const expression='(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));const until=async fn=>{for(let i=0;i<180;i++){const v=fn();if(v)return v;await wait(30);}throw Error("DOM expectation timed out")};const check=(ok,msg)=>{if(!ok)throw Error(msg)};const card=name=>[...document.querySelectorAll(".sm-card")].find(c=>c.getAttribute("aria-label")===name);'+code+'})()';
  const result=await cmd('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true},sessionId);
  if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description??JSON.stringify(result.exceptionDetails));
  return result.result.value;
 };
 const shot=async name=>{const png=Buffer.from((await cmd('Page.captureScreenshot',{format:'png'},sessionId)).data,'base64');writeFileSync(path.join(out,name),png);evidence.screenshots.push({name,sha256:hash(png)});};
 for(const [width,height] of [[454,412],[660,604]]){
  await cmd('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false},sessionId);
  await evaluate(`
   await until(()=>document.querySelectorAll('.sm-card').length===105);
   check(document.querySelectorAll('.sm-tab[data-primary=true]').length===2,'Primary tab count');
   check(document.querySelectorAll('.sm-tab[data-primary=false]').length===5,'Secondary views');
   document.querySelector('.sm-menu').click();
   check(document.querySelector('[data-tab=license]').getBoundingClientRect().width>0,'Menu did not open');
   document.querySelector('.sm-menu').click();await wait(80);return true;`);
  await shot('presets-'+width+'.png');
  evidence.checks.push(await evaluate(`
   document.querySelector('[aria-label="Picture in Picture"]').click();
   await until(()=>document.querySelectorAll('.sm-card').length===16);
   const rect=s=>document.querySelector(s).getBoundingClientRect();
   const badge=document.querySelector('[aria-label="Badge NE"]');
   const mask=badge.querySelector('.sm-tile-mask');
   const slider=badge.querySelector('.sm-transport input');
   const scrub=v=>{slider.value=v;slider.dispatchEvent(new Event('input'));};
   scrub('0');check(+mask.getAttribute('width')===120,'Full-frame mask missing');
   scrub('100');check(+mask.getAttribute('width')===67.5&&+mask.getAttribute('rx')===33.75,'Circle mask missing');
   badge.querySelector('.sm-preview').click();
   check(qa.stats.commits===0,'Scrubbing applied a preset');
   const views=[...document.querySelectorAll('.sm-tab')].filter(t=>t.getBoundingClientRect().width).length;
   const tiles=[...document.querySelectorAll('.sm-card-preview')].map(n=>n.getBoundingClientRect());
   check(views===2&&tiles[0].top===tiles[1].top&&tiles[2].top>tiles[0].top,'Dock must show two tabs and two columns');
   check(rect('.sm-size').bottom<=innerHeight+1,'Slider clipped');
   const title=document.querySelector('.sm-current');
   check(title.scrollWidth<=title.clientWidth+1,'PIP label truncated');
   check(rect('.sm-match-count').right<=rect('.sm-select').left,'Heading overflow');
   return {name:'Two-column PIP dock',width:innerWidth,pass:true,tile:tiles[0].width};`));
  await shot('pip-'+width+'.png');
  await evaluate("document.querySelector('[aria-label=\"All Presets\"]').click();await until(()=>document.querySelectorAll('.sm-card').length===105);return true;");
 }
 await cmd('Emulation.setDeviceMetricsOverride',{width:360,height:820,deviceScaleFactor:1,mobile:false},sessionId);
 evidence.checks.push(await evaluate(`
  await until(()=>document.querySelectorAll('.sm-card').length===105);
  check(document.querySelector('#app').scrollWidth<=innerWidth+1,'360px root overflow');
  check(qa.stats.commits===0&&qa.stats.creates===0,'Startup wrote host');
  const search=document.querySelector('[aria-label="Search presets"]');
  const discover=document.querySelector('[aria-label="Find disappearance presets"]');
  check(discover,'Missing one-click Disappear discovery');discover.click();
  await until(()=>card('Soft Exit')&&document.querySelectorAll('.sm-card').length<105);
  document.querySelector('[aria-label="Clear filters and search"]').click();
  await until(()=>document.querySelectorAll('.sm-card').length===105);
  const searchStart=performance.now();
  search.value='disappear';search.dispatchEvent(new Event('input',{bubbles:true}));
  await until(()=>card('Soft Exit')&&document.querySelectorAll('.sm-card').length<105);
  const searchMs=performance.now()-searchStart;
  check(!card('Quiet Fade'),'Disappearance search includes fade-in');
  check(qa.stats.commits===0,'Search wrote host');
  const preview=card('Soft Exit').querySelector('.sm-preview');check(preview,'Missing card preview');preview.click();
  await wait(100);check(qa.stats.commits===0&&qa.stats.creates===0,'Preview wrote host');
  return {name:'105 original presets; Disappear search finds Soft Exit, excludes Quiet Fade; preview does not apply',pass:true,firstLibraryMs:window.firstLibraryMs,searchMs,matchingCards:document.querySelectorAll('.sm-card').length};
 `));
 await shot('disappear-search-360.png');
 evidence.checks.push(await evaluate(`
  card('Soft Exit').click();await until(()=>qa.stats.commits===1);await wait(150);
  check(qa.stats.creates===1&&qa.video.components.length===1,'Fresh one-click attach did not create exactly one effect');
  check(qa.stats.audioReads===0,'Linked audio inspected');
  check(qa.nativeValue('transform.opacity.a')===100&&qa.nativeValue('transform.opacity.b')===0&&qa.nativeValue('transform.scaleX.b')===90,'Soft Exit values incorrect');
  check(qa.stats.commits===1,'One click did not create one transaction');
  check(document.body.textContent.includes('1 applied, 0 failed, 0 skipped'),'Missing apply receipt');
  return {name:'One Soft Exit card click: linked video only, one effect and transaction; 100→0 opacity, B scale 90%',pass:true,stats:{...qa.stats}};
 `));
 await shot('soft-exit-applied-360.png');
 evidence.checks.push(await evaluate(`
  const search=document.querySelector('[aria-label="Search presets"]');
  search.value='';search.dispatchEvent(new Event('input',{bubbles:true}));
  await until(()=>document.querySelectorAll('.sm-card').length===105);
  search.value='quiet fade';search.dispatchEvent(new Event('input',{bubbles:true}));
  await until(()=>card('Quiet Fade'));
  card('Quiet Fade').click();await until(()=>qa.stats.commits===2);await wait(150);
  check(qa.stats.creates===1&&qa.video.components.length===1,'Reapply added duplicate effect');
  check(qa.nativeValue('transform.opacity.a')===0&&qa.nativeValue('transform.opacity.b')===100&&qa.nativeValue('transform.scaleX.b')===100,'Old state values not fully reset');
  qa.selectAudioOnly();card('Quiet Fade').click();
  await until(()=>document.body.textContent.includes('Select a video clip'));
  check(qa.stats.commits===2&&qa.stats.creates===1&&qa.stats.audioReads===0,'Audio-only selection mutated host');
  search.value='';search.dispatchEvent(new Event('input',{bubbles:true}));
  await until(()=>document.querySelectorAll('.sm-card').length===105);
  return {name:'Quiet Fade reuses effect and resets prior values; audio-only refusal; all 105 restored',pass:true,stats:{...qa.stats}};
 `));
 await cmd('Emulation.setDeviceMetricsOverride',{width:660,height:820,deviceScaleFactor:1,mobile:false},sessionId);
 await evaluate("await wait(100);check(document.querySelector('#app').scrollWidth<=innerWidth+1,'660px overflow');return true;");
 await shot('full-library-660.png');
 evidence.checks.push(await evaluate(`
  qa.selectLinked();document.querySelector('[data-tab="inspector"]').click();
  await until(()=>document.querySelector('.sm-preview-title'));
  const panel=document.querySelector('#sm-panel-inspector');
  check(!panel.querySelector('.sm-state-btn,.sm-live,.sm-guide-toggle,.sm-canvas-tools,.sm-editor-quick,[data-action="live"]'),'Unexpected preview controls');
  check(!/Illustrative sample|Live sequence|Clip actions|Copy A → B/i.test(panel.textContent),'Extra inspector text');
  check(panel.querySelector('.sm-tools').firstElementChild.classList.contains('sm-parameters'),'Parameters must follow preview');
  const slider=panel.querySelector('[aria-label="Preview time"]');
  for(const [time,alpha] of [[0,0],[1000,1]]){
   slider.value=String(time);slider.dispatchEvent(new Event('input'));
   check(Number(panel.querySelector('.sm-stage .sm-subject').getAttribute('opacity'))===alpha,'Wrong preview endpoint '+time+' actual '+panel.querySelector('.sm-stage .sm-subject').getAttribute('opacity')+' at '+slider.value+' disabled '+slider.disabled);
  }
  check(qa.stats.commits===2,'Scrubbing edited the clip');
  return {name:'Read-only Manage transport, correct A/B opacity and direct parameter access',pass:true};
 `));
 await shot('manage-660.png');
 await cmd('Emulation.setDeviceMetricsOverride',{width:454,height:412,deviceScaleFactor:1,mobile:false},sessionId);
 await evaluate("await wait(80);check(document.querySelector('.sm-monitor').getBoundingClientRect().right<=document.querySelector('.sm-transfers').getBoundingClientRect().left,'Transfer tools overlap');return true;");
 await shot('manage-454.png');
 for(const scale of [1,1.25,1.5,2]){
  await cmd('Emulation.setDeviceMetricsOverride',{width:660,height:820,deviceScaleFactor:scale,mobile:false},sessionId);
  evidence.checks.push(await evaluate(`

   await wait(60);
   check(devicePixelRatio===${scale},'Unexpected pixel ratio');
   check(document.querySelector('#app').scrollWidth<=innerWidth+1,'Inspector overflow');
   const rect=document.querySelector('.sm-stage').getBoundingClientRect();
   check(rect.width>0&&rect.height>0&&rect.left>=0&&rect.right<=innerWidth&&rect.top>=0&&rect.bottom<=innerHeight,'Clipped preview');
   check(qa.stats.commits===2,'Resizing wrote to host');
   return {name:'Manage preview at '+devicePixelRatio+'x',pass:true};
  `));
  await shot('preview-660-'+Math.round(scale*100)+'.png');
 }
 await cmd('Emulation.setDeviceMetricsOverride',{width:660,height:820,deviceScaleFactor:1,mobile:false},sessionId);
 // Read the locked source presets independently; evaluate each card in actual browser DOM.
 const presetDir=path.join(panel,'presets/bundled');
 const originals=readdirSync(presetDir).filter(n=>n.endsWith('.stmpreset')).map(n=>JSON.parse(readFileSync(path.join(presetDir,n),'utf8')));
 const ids=['transform.scaleX.a','transform.scaleY.a','transform.opacity.a','transform.scaleX.b','transform.scaleY.b','transform.opacity.b'];
 const expected=originals.map(p=>({id:p.presetId,name:p.name,values:Object.fromEntries(ids.map(id=>[id,p.parameters[id]===undefined?bindings.find(b=>b.logicalId===id).defaultVal:p.parameters[id]*100]))}));
 const applied=await evaluate('const expected='+JSON.stringify(expected)+';'+`
  document.querySelector('[data-tab="library"]').click();
  await until(()=>document.querySelector('[aria-label="Clear filters and search"]'));
  document.querySelector('[aria-label="Clear filters and search"]').click();
  await until(()=>document.querySelectorAll('.sm-card').length===105);
  check(expected.length===105,'Original source preset count changed');
  check(new Set([...document.querySelectorAll('.sm-card')].map(c=>c.getAttribute('aria-label'))).size===105,'Original card names duplicated');
  const start={...qa.stats},names=[],times=[],writes={};
  for(const preset of expected){
   const current=card(preset.name);check(current,'Missing original card '+preset.name);
   qa.freshLinked();
   const before={...qa.stats},clickStart=performance.now();current.click();
   await until(()=>qa.stats.commits===before.commits+1&&!document.querySelector('[aria-label="Search presets"]').disabled&&document.body.textContent.includes('1 applied, 0 failed, 0 skipped'));
   times.push(performance.now()-clickStart);
   check(qa.stats.creates===before.creates+1&&qa.video.components.length===1,'Not exactly one effect and transaction for '+preset.name);
   check(qa.stats.audioReads===0,'Audio chain inspected for '+preset.name);
   for(const [id,value] of Object.entries(preset.values))check(Math.abs(qa.nativeValue(id)-value)<1e-8,preset.name+' '+id+' native state mismatch');
   writes[preset.id]=qa.readCreative();
   check(Object.keys(writes[preset.id]).length===69,'Incomplete native contract');
   qa.undo();check(qa.video.components.length===0,'Undo left an effect on '+preset.name);
   qa.redo();check(qa.video.components.length===1&&JSON.stringify(qa.readCreative())===JSON.stringify(writes[preset.id]),'Redo mismatch '+preset.name);
   names.push(preset.name);
  }
  check(qa.stats.commits-start.commits===105&&qa.stats.creates-start.creates===105,'Expected 105 one-click operations');
  times.sort((a,b)=>a-b);
  const clickToReceiptMs={p50:times[Math.ceil(times.length*.5)-1],p95:times[Math.ceil(times.length*.95)-1],max:times[times.length-1]};
  return {writes,undoRedoCycles:names.length,clickToReceiptMs,name:'All 105 preset cards clicked in actual Chromium DOM on fresh synthetic linked clips; one effect/transaction, verified A/B scale and opacity, no audio inspection',pass:true,count:names.length,commits:qa.stats.commits-start.commits,creates:qa.stats.creates-start.creates,audioReads:qa.stats.audioReads,names};
 `);
 const {writes,...summary}=applied;
 evidence.checks.push(summary);
 writeFileSync(path.join(out,'native-writes.json'),JSON.stringify({assets:evidence.assets,writes}));
 await evaluate("document.querySelector('[data-tab=inspector]').click();await until(()=>document.querySelector('.sm-preview-title'));return true;");
 // Read back every editable binding through a fresh selection after committing it.
 evidence.checks.push(await evaluate(`
  const panel=()=>document.querySelector('#sm-panel-inspector');
  const inputs=()=>[...panel().querySelectorAll('[data-param]')];
  const value=f=>f.type==='checkbox'?f.checked:f.value;
  const id=f=>f.dataset.param+(f.dataset.axis||'');
  const uniform=panel().querySelector('[aria-label="Uniform Scale"]');
  if(uniform.getAttribute('aria-pressed')==='true')uniform.click();
  const fields=inputs(), keys=new Set(fields.map(f=>f.dataset.param));
  check(keys.size===69,'Expected 69 editable parameters, got '+keys.size);
  const expected={},start=qa.stats.commits;
  for(const f of fields){
    const key=id(f), old=value(f), n=Number(old);
    if(f.type==='checkbox')f.checked=!old;
    else if(f.type==='color')f.value=old==='#336699'?'#996633':'#336699';
    else if(f.tagName==='SELECT')f.value=String((n+1)%f.options.length);
    else if(f.dataset.axis)f.value=String(n===42?45:42);
    else if(key.includes('curveX1'))f.value=String(n===0.15?.2:.15);
    else if(key.includes('curveX2'))f.value=String(n===.85?.8:.85);
    else if(key.startsWith('crop.'))f.value=String(n===7?8:7);
    else if(key.startsWith('transform.scale'))f.value=String(n===87?88:87);
    else if(key==='motionBlur.samples')f.value=String(n===16?17:16);
    else if(key==='transition.bounce.count')f.value=String(n===3?4:3);
    else f.value=String(n===.5?.6:.5);
    expected[key]=value(f);
    check(expected[key]!==old,'No change for '+key);
    const before=qa.stats.commits;
    f.dispatchEvent(new Event('change',{bubbles:true}));
    await until(()=>!f.disabled);
    check(qa.stats.commits===before+1,'Wrong commit count for '+key+' '+panel().querySelector('.sm-operation-status').textContent);
  }
  const refresh=panel().querySelector('[data-action="refresh"]');
  refresh.click();await until(()=>!refresh.isConnected&&inputs().length===fields.length);
  for(const f of inputs()){
   const a=value(f),b=expected[id(f)];
   check(a===b||Math.abs(Number(a)-Number(b))<1e-5,'Readback '+id(f)+' was '+a+' expected '+b);
  }
  return {name:'Manage fields write and refresh',pass:true,bindings:keys.size,fields:fields.length,commits:qa.stats.commits-start,ids:[...keys]};
 `));
 evidence.checks.push(await evaluate(`
  const actions=[...document.querySelectorAll('[data-pair]')],resets=[...document.querySelectorAll('[data-default]')];
  check(actions.length===69&&resets.length===69,'Parameter actions missing');
  const run=async(b)=>{
   const before=qa.stats.commits;b.click();await until(()=>!b.disabled);
   check(qa.stats.commits===before+1,'No transaction for '+b.outerHTML);
  };
  const snapshot=id=>JSON.stringify(qa.nativeValue(id));
  for(const b of actions){
   const a=b.dataset.pair,z=a.slice(0,-1)+'b';
   // Copying makes both sides identical. Give the next route distinct inputs.
   if(snapshot(a)===snapshot(z)){
    const f=document.querySelector('[data-param="'+a+'"]');
    if(f.type==='checkbox')f.checked=!f.checked;
    else if(f.type==='color')f.value=f.value==='#123456'?'#abcdef':'#123456';
    else f.value=Number(f.value)===12?'15':'12';
    f.dispatchEvent(new Event('change',{bubbles:true}));
    await until(()=>!f.disabled);
   }
   const av=snapshot(a),bv=snapshot(z);
   check(av!==bv,'Indistinguishable test values for '+a);
   await run(b);
   check(snapshot(a)===(b.dataset.route==='→'?av:bv)&&snapshot(z)===(b.dataset.route==='←'?bv:av),'Pair mismatch '+a);
  }
  for(const b of resets)await run(b);
  check(!qa.stats.audioReads,'Unexpected audio access');
  return {name:'Paired transfers and property resets',pass:true,actions:actions.length,resets:resets.length};
 `));
 await evaluate(`
   const change=async(f,v)=>{f.value=v;f.dispatchEvent(new Event('change'));await until(()=>!f.disabled)};
   await change(document.querySelector('[data-param="transition.easing"]'),'4');
   await change(document.querySelector('[aria-label="Ease Out"]'),'2');
   await change(document.querySelector('[aria-label="Ease In"]'),'4');
   check(qa.nativeValue('transition.curveX1')===.42&&qa.nativeValue('transition.curveX2')===.36,'Handle menus');
   const slider=document.querySelector('[aria-label="Preview time"]');
   slider.value='1000';slider.dispatchEvent(new Event('input'));
   document.querySelector('.sm-view').scrollTop=0;
   await wait(100);return true;
 `);
 await shot('easing-660.png');
 await cmd('Emulation.setDeviceMetricsOverride',{width:660,height:604,deviceScaleFactor:1,mobile:false},sessionId);
 await evaluate("await wait(80);return true");
 await shot('walkthrough-manage.png');
 const grip=await evaluate(`
   const r=document.querySelector('.sm-divider').getBoundingClientRect();
   return {x:r.left+r.width/2,y:r.top+r.height/2,commits:qa.stats.commits};
 `);
 for(const [type,dy,buttons] of [['mousePressed',0,1],['mouseMoved',-24,1],['mouseReleased',-24,0]]){
   await cmd('Input.dispatchMouseEvent',{type,x:grip.x,y:grip.y+dy,buttons,button:'left',clickCount:1},sessionId);
 }
 evidence.checks.push(await evaluate(`
   const bar=document.querySelector('.sm-divider');
   check(Number(bar.getAttribute('aria-valuenow'))<43,'Pointer drag had no effect');
   bar.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));
   check(qa.stats.commits===${grip.commits},'Drag wrote to host');
   return {name:'Pointer drag and keyboard reset',pass:true};
 `));
 evidence.checks.push(await evaluate(`
   const split=document.querySelector('.sm-divider'),monitor=document.querySelector('.sm-monitor');
   const start=monitor.getBoundingClientRect().width,before=qa.stats.commits;
   split.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp'}));
   check(monitor.getBoundingClientRect().width<start,'Divider did not resize');
   split.dispatchEvent(new MouseEvent('dblclick'));
   check(monitor.getBoundingClientRect().width===start&&qa.stats.commits===before,'Preview reset wrote parameters');
   const easing=[...document.querySelectorAll('.sm-accordion-header')].find(b=>b.textContent.includes('Easing'));
   easing.click();
   check(!document.querySelector('.sm-easing-grid').getBoundingClientRect().height,'Nested easing did not collapse');
   easing.click();
   check(document.querySelector('.sm-easing-grid').getBoundingClientRect().height,'Nested easing did not reopen');
   const uniform=document.querySelector('[aria-label="Uniform Scale"]');
   if(uniform.getAttribute('aria-pressed')==='false')uniform.click();
   check(uniform.getAttribute('aria-pressed')==='true','Cannot link matching scales');
   const menu=document.querySelector('[aria-label="Anchor Point"]');
   const move=async v=>{menu.value=v;menu.dispatchEvent(new Event('change'));await until(()=>!menu.disabled)};
   const x=document.querySelector('[data-param="transform.position.a"][data-axis=x]');
   check(x.value==='960','Position missing sequence dimensions');
   await move('0');
   check(qa.stats.commits===before+1&&x.value==='0','Anchor must compensate position in same transaction');
   for(const side of ['a','b']){
     const point=qa.nativeValue('transform.anchor.'+side);
     check(point.x===0&&point.y===0,'Incorrect pivot');
   }
   await move('4');check(x.value==='960','Center did not restore position');
   return {name:'Dock divider and compensated anchor menu',pass:true};
 `));
 for(const width of [260,320,439,454,660]){
   await cmd('Emulation.setDeviceMetricsOverride',{width,height:604,deviceScaleFactor:1,mobile:false},sessionId);
   evidence.checks.push(await evaluate(`
     const anchor=document.querySelector('[aria-label="Anchor Point"]');
     anchor.scrollIntoView({block:'start'});await wait(70);
     const a=document.querySelector('[data-param="transform.position.a"]'),b=document.querySelector('[data-param="transform.position.b"]');
     const routes=[...document.querySelectorAll('[data-pair="transform.position.a"]')];
     const rect=node=>node.getBoundingClientRect();
     check(routes.length===3&&routes.every(node=>rect(node).width>=18&&rect(node).height>=16),'Missing transfer buttons '+innerWidth);
     check(rect(a).left>=0&&rect(b).right<=innerWidth&&rect(a).width>20&&rect(b).width>20,'Position clipped '+innerWidth);
     check(rect(a).right<=rect(routes[0]).left&&rect(b).left>=rect(routes[2]).right,'Controls overlap '+innerWidth);
     if(innerWidth>=440)check(rect(document.querySelector('.sm-stage')).top>=0,'Preview scrolled away');
     const row=a.closest('.sm-pair');
     check(row.scrollWidth<=row.clientWidth+1,'Transform overflow '+innerWidth);
     return {name:'Paired controls in dock',width:innerWidth,pass:true};
   `));
   await shot('transform-'+width+'.png');
 }
 await cmd('Emulation.setDeviceMetricsOverride',{width:660,height:820,deviceScaleFactor:1,mobile:false},sessionId);
 evidence.checks.push(await evaluate(`
  const crop=[...document.querySelectorAll('.sm-accordion-header')].find(h=>h.textContent.includes('Crop & Mask'));
  if(crop.getAttribute('aria-expanded')!=='true')crop.click();
  const change=async(f,v)=>{f.value=v;f.dispatchEvent(new Event('change'));await until(()=>!f.disabled)};
  for(const side of ['a','b']){
   for(const edge of ['left','right','top','bottom'])await change(document.querySelector('[data-param="crop.'+edge+'.'+side+'"]'),'20');
   const start=qa.stats.commits;
   for(const axis of ['X','Y'])await change(document.querySelector('[aria-label="Content Offset '+side.toUpperCase()+' '+axis+'"]'),'5');
   check(qa.stats.commits===start+2,'Offset undo groups');
   for(const edge of ['left','top'])check(Math.abs(qa.nativeValue('crop.'+edge+'.'+side)-15)<1e-6,'Window start');
   for(const edge of ['right','bottom'])check(Math.abs(qa.nativeValue('crop.'+edge+'.'+side)-25)<1e-6,'Window end');
   const anchor=qa.nativeValue('transform.anchor.'+side);
   check(Math.abs(anchor.x-45)<1e-6&&Math.abs(anchor.y-45)<1e-6,'Anchor compensation');
  }
  crop.scrollIntoView({block:'center'});await wait(80);
  return {name:'Content Offset on both states and axes with one transaction per edit',pass:true};
 `));
 await shot('crop-660.png');
 await cmd('Target.closeTarget',{targetId});
 evidence.passed=true;
 console.log('PASS actual Chromium DOM one-tap disappearance + reapply; synthetic Adobe host only');
} catch(error){evidence.passed=false;evidence.failure=String(error.message??error);throw error;} finally{
 writeFileSync(path.join(out,'report.json'),JSON.stringify(evidence,null,2)+'\n');
 writeFileSync(path.join(out,'browser.log'),stderr);
 server.close();
 // Close the disposable browser through CDP before trying to remove its profile.
 if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify({id:9999999,method:'Browser.close'}));
 if(browser)await new Promise(resolve=>{if(browser.exitCode!==null)resolve();else{browser.once('exit',resolve);setTimeout(()=>{browser.kill('SIGTERM');resolve();},5000).unref();}});
 socket?.close();
 try{
  if(path.dirname(realpathSync(temp))!==realpathSync(tmpdir())||!path.basename(temp).startsWith('sm-one-tap-'))throw Error('Refusing to remove unexpected browser fixture profile');
  rmSync(temp,{recursive:true,force:true,maxRetries:12,retryDelay:250});
 }catch(error){evidence.cleanupFailure=String(error.message??error);console.error('Browser fixture cleanup failed: '+evidence.cleanupFailure);process.exitCode=1;writeFileSync(path.join(out,'report.json'),JSON.stringify(evidence,null,2)+'\n');}
}
}
await main();
