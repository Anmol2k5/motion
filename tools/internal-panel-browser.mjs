// Browser fixture against the exact generated 26.0.2 internal panel stage.
// This never invokes Premiere or the user's computer, and cannot certify
// UXP, actual Adobe playback, or release installation.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,readdirSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';

const stage=path.resolve(process.argv[2]??'');
if(process.argv.length!==3)throw Error('Usage: node tools/internal-panel-browser.mjs <internal staging directory>');
const receipt=JSON.parse(readFileSync(path.join(stage,'receipt.json'),'utf8'));
assert.equal(receipt.kind,'statemotion-internal-2602-js-development');assert.equal(receipt.hostCertified,false);assert.equal(receipt.commercial,false);
const data=Object.fromEntries(Object.entries(receipt.files).map(([name,meta])=>{
 const bytes=readFileSync(path.join(stage,'panel',name));
 assert.equal(bytes.length,meta.bytes);assert.equal(createHash('sha256').update(bytes).digest('hex'),meta.sha256);return [name,bytes];
}));
assert.deepEqual(readdirSync(path.join(stage,'panel')).sort(),['dist','index.html','manifest.json']);
assert.deepEqual(readdirSync(path.join(stage,'panel/dist')).sort(),['main.css','main.js']);
const manifest=JSON.parse(data['manifest.json']);assert.equal(manifest.host.minVersion,'26.0.2');assert.notEqual(manifest.id,'io.github.anmol2k5.statemotion.panel');
assert.equal(manifest.requiredPermissions.network,undefined);assert.equal(manifest.requiredPermissions.enableAddon,undefined);

const fixture=`<script>
class Folder {
 constructor(name=''){this.name=name;this.entries=new Map()}
 async getEntry(name){if(!this.entries.has(name))throw Error('missing');return this.entries.get(name)}
 async createFolder(name){const f=new Folder(name);this.entries.set(name,f);return f}
 async createFile(name){const self=this,f={name,value:'',async read(){return this.value},async write(text){this.value=text},async delete(){self.entries.delete(name)}};this.entries.set(name,f);return f}
 async getEntries(){return [...this.entries.values()]}
}
const folder=new Folder(),stats={addon:0,credential:0,network:0,writes:0,report:''};
window.stats=stats;window.fixtureFolder=folder;
const missing=new URL(location.href).searchParams.get('case')==='missing';
const storage={localFileSystem:{getDataFolder:async()=>folder}};
Object.defineProperty(storage,'secureStorage',{get(){stats.credential++;throw Error('Unexpected credential access')}});
window.require=name=>{
 if(name==='uxp')return {host:{version:'26.0.2'},versions:{uxp:'8.2.0'},storage};
 if(name==='premierepro'){
  if(missing)throw Error('Fixture module absent');
  return {Project:{getActiveProject:async()=>null},VideoFilterFactory:{createComponent:()=>{stats.writes++;throw Error('Unexpected effect write')}}};
 }
 stats.addon++;throw Error('Native addon unavailable in internal lab');
};
window.fetch=()=>{stats.network++;throw Error('Unexpected network request')};
Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{stats.report=text}}});
</script>`;
const html=data['index.html'].toString('utf8').replace('<script src="./dist/main.js"></script>',fixture+'<script src="./dist/main.js"></script>');
const server=createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost');
 if(url.pathname==='/'){res.setHeader('Content-Type','text/html');res.end(html);}
 else if(url.pathname==='/dist/main.js'||url.pathname==='/dist/main.css'){res.setHeader('Content-Type',url.pathname.endsWith('.js')?'application/javascript':'text/css');res.end(data[url.pathname.slice(1)]);}
 else{res.statusCode=404;res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const temp=mkdtempSync(path.join(tmpdir(),'sm-internal-browser-'));
const browser=spawn(process.env.CHROMIUM||'chromium',['--headless','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--disable-background-networking','--no-first-run','--remote-debugging-port=0','--user-data-dir='+path.join(temp,'profile'),'about:blank'],{env:{...process.env,XDG_CACHE_HOME:path.join(temp,'cache')},stdio:['ignore','ignore','pipe']});
let socket,stderr='';
try{
 const endpoint=await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('Browser startup timeout')),15000);
  browser.on('error',e=>{clearTimeout(timer);reject(e)});
  browser.stderr.on('data',chunk=>{stderr+=chunk;const match=stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);if(match){clearTimeout(timer);resolve(match[1]);}});
 });
 socket=new WebSocket(endpoint);await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
 let count=0;const pending=new Map();
 socket.addEventListener('message',e=>{const msg=JSON.parse(e.data);if(pending.has(msg.id)){const saved=pending.get(msg.id);pending.delete(msg.id);msg.error?saved.reject(Error(msg.error.message)):saved.resolve(msg.result);}});
 const cmd=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const id=++count;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));});
 async function page(url,script,screenshot){
  const {targetId}=await cmd('Target.createTarget',{url:'about:blank'});
  const {sessionId}=await cmd('Target.attachToTarget',{targetId,flatten:true});
  await cmd('Emulation.setDeviceMetricsOverride',{width:320,height:760,deviceScaleFactor:1,mobile:false},sessionId);
  await cmd('Page.enable',{},sessionId);
  // Wait for the fixture's committed document instead of evaluating against
  // a transient about:blank execution context; only readiness is retried.
  await cmd('Page.navigate',{url},sessionId);
  let ready=false;
  for(let attempt=0;attempt<150&&!ready;attempt++){
   try{ready=(await cmd('Runtime.evaluate',{expression:'location.href==='+JSON.stringify(new URL(url).href)+'&&document.readyState==="complete"&&!!window.stats',returnByValue:true},sessionId)).result.value===true;}
   catch(error){if(!/context|navigation/i.test(error.message))throw error;}
   if(!ready)await new Promise(resolve=>setTimeout(resolve,40));
  }
  if(!ready)throw Error('Internal fixture page never reached ready state');
  try{
   const expression=`(async()=>{const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));const until=async fn=>{for(let i=0;i<150;i++){const value=fn();if(value)return value;await wait(30);}throw Error('DOM expectation timed out')};const check=(ok,msg)=>{if(!ok)throw Error(msg)};${script}})()`;
   const result=await cmd('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true},sessionId);
   if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description??JSON.stringify(result.exceptionDetails));
   assert.equal(result.result.value,'PASS');
   const shot=await cmd('Page.captureScreenshot',{format:'png'},sessionId);writeFileSync(path.join(stage,screenshot),Buffer.from(shot.data,'base64'));
  }finally{await cmd('Target.closeTarget',{targetId});}
 }
 await page(origin,`
  await until(()=>document.querySelectorAll('.sm-card').length===105);
  const banner=document.querySelector('.sm-internal-banner');
  check(banner&&banner.textContent.includes('INTERNAL QA ONLY'),'Internal warning missing');
  check(fixtureFolder.entries.has('statemotion-internal-2602-data')&&!fixtureFolder.entries.has('statemotion-panel-data'),'Data folder not isolated');
  check(document.querySelector('#app').scrollWidth<=innerWidth,'Internal panel has horizontal overflow');
  document.querySelector('[data-mode="keys"]').click();await until(()=>document.querySelectorAll('.sm-card').length===57);
  document.querySelector('.sm-card').click();await until(()=>document.querySelector('[data-action="native-bake-review"]'));
  check(document.querySelector('[data-action="native-bake-review"]').disabled,'Unsupported host should not review keyframes');
  document.querySelector('[data-tab="license"]').click();await until(()=>document.querySelector('.sm-license'));
  check(!document.querySelector('[data-license-action="activate"]'),'Lab exposed activation');
  document.querySelector('[data-tab="diagnostics"]').click();
  await until(()=>document.querySelector('.sm-runtime-status')?.textContent.includes('26.0.2'));
  document.querySelector('[aria-label="Copy debug report to clipboard"]').click();await until(()=>stats.report);
  check(stats.report.includes('26.0.2')&&stats.report.includes('8.2.0')&&stats.report.includes('not host certification'),'Copied report omits runtime/profile');
  check(stats.addon===0&&stats.credential===0&&stats.network===0&&stats.writes===0,'Lab made forbidden activation/network/write call');
  check(banner.isConnected,'Warning lost during navigation');return 'PASS';`,'internal-browser-diagnostics.png');
 await page(origin+'/?case=missing',`
  await until(()=>document.querySelector('.sm-runtime-status')?.textContent.includes('26.0.2'));
  check(document.querySelector('.sm-internal-banner'),'Warning missing from startup fallback');
  check(document.body.textContent.includes('PanelInitFailed'),'Missing module not shown as an initialization failure');
  check(!document.querySelector('.sm-card'),'Startup fallback must not launch a fake host');
  check(stats.addon===0&&stats.credential===0&&stats.network===0&&stats.writes===0,'Unexpected call during fallback');return 'PASS';`,'internal-browser-fallback.png');
 console.log('PASS actual Chromium, exact staged internal bundle, 105/57 library, native/credential/network isolation, diagnostic copy and genuine missing-module fallback (fake Adobe host)');
}finally{
 server.close();
 if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify({id:9999999,method:'Browser.close'}));
 await new Promise(resolve=>{if(browser.exitCode!==null)resolve();else{browser.once('exit',resolve);setTimeout(()=>{browser.kill('SIGTERM');resolve();},5000).unref();}});socket?.close();
 try{
  if(path.dirname(realpathSync(temp))!==realpathSync(tmpdir())||!path.basename(temp).startsWith('sm-internal-browser-'))throw Error('Refusing to remove unexpected internal browser fixture profile');
  rmSync(temp,{recursive:true,force:true,maxRetries:12,retryDelay:250});
 }catch(error){const message=String(error.message??error);console.error('Internal browser fixture cleanup failed: '+message);writeFileSync(path.join(stage,'internal-browser-cleanup-failure.txt'),message);process.exitCode=1;}
}
