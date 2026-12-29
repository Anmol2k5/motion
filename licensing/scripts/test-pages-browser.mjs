// Real Chromium DOM end-to-end test, local HTTP/SQLite only. Does NOT open
// merchant checkout or charge a card. The signed webhook is synthetic.
import { randomBytes,generateKeyPairSync,createHmac } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { openDatabase } from '../db.mjs';
import {createStore} from '../store.mjs';
import {createLicenseServer} from '../http.mjs';
const secret=randomBytes(32).toString('base64url'),adminToken=randomBytes(32).toString('base64url');
const db=openDatabase(':memory:');
const store=createStore({db,signing:{privateKey:generateKeyPairSync('ed25519').privateKey,kid:'browser-fixture'},
  keySeed:randomBytes(32),config:{payments:{secret,storeId:1,variantId:2,testMode:true,
  checkoutUrl:'https://statemotion-example.lemonsqueezy.com/checkout/buy/8b19d1a6-5413-4e50-a239-bf489e6d934e'}}});
const server=createLicenseServer({store,adminToken,enableLocalPages:true});
server.listen(0,'127.0.0.1');await once(server,'listening');
const base='http://127.0.0.1:'+server.address().port;
const temp=mkdtempSync(join(tmpdir(),'sm-pages-browser-'));
const chrome=spawn(process.env.CHROMIUM||'chromium',['--headless','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking',
  '--disable-gpu','--no-first-run','--remote-debugging-port=0','--user-data-dir='+join(temp,'profile'),'about:blank'],
 {env:{...process.env,XDG_CACHE_HOME:join(temp,'cache')},stdio:['ignore','ignore','pipe']});
let socket;
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
try{
 const endpoint=await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(new Error('Chromium startup timeout')),15000);let stderr='';
   chrome.once('error',error=>{clearTimeout(timer);reject(error);});
   chrome.once('exit',code=>{clearTimeout(timer);reject(new Error('Chromium exited before startup (code '+code+')'));});
   chrome.stderr.on('data',chunk=>{stderr+=chunk;const found=stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);if(found){clearTimeout(timer);resolve(found[1]);}});
 });
 socket=new WebSocket(endpoint);await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
 let seq=0;const pending=new Map();
 socket.addEventListener('message',event=>{
   const p=JSON.parse(event.data);const cb=pending.get(p.id);if(cb){pending.delete(p.id);clearTimeout(cb.timer);p.error?cb.reject(new Error('CDP error')):cb.resolve(p.result);}
 });
 const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{
   const id=++seq;const timer=setTimeout(()=>{pending.delete(id);reject(new Error('CDP timeout: '+method));},10000);
   pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));
 });
 const {targetId}=await send('Target.createTarget',{url:'about:blank'});
 const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true});
 const evaluate=async expression=>{
   const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true},sessionId);
   if(result.exceptionDetails)throw new Error('Browser fixture evaluation failed');
   return result.result.value;
 };
 async function until(expression){
   for(let i=0;i<100;i++){if(await evaluate(expression))return;await wait(50);}
   throw new Error('Browser condition timed out: '+expression);
 }
 await send('Page.navigate',{url:base+'/operator'},sessionId);
 await until("Boolean(document.getElementById('run'))");
 // Fixture simulates explicit reviewed confirmation, not customer authorization.
 await evaluate(`document.getElementById('token').value=${JSON.stringify(adminToken)};document.getElementById('action').value='issue';document.getElementById('action').dispatchEvent(new Event('change'));document.getElementById('limit').value='1';document.getElementById('review').checked=true;window.confirm=()=>true;document.getElementById('run').click();true`);
 await until("document.getElementById('status').textContent==='Service confirmed the operation.'");
 const issued=await evaluate("JSON.parse(document.getElementById('output').textContent)");
 assert.match(issued.licenseKey,/^SM1-/);assert.equal(issued.deviceLimit,1);
 await evaluate("document.getElementById('clear').click();true");
 assert.equal(await evaluate("document.getElementById('token').value"),'');
 assert.ok(!(await evaluate('document.body.textContent')).includes(issued.licenseKey));
 await send('Page.navigate',{url:base+'/purchase'},sessionId);
 await until("Boolean(document.getElementById('begin'))");
 await evaluate("document.getElementById('begin').click();true");
 await until("!document.getElementById('checkout').hidden");
 const code=await evaluate("document.getElementById('claim-code').value");
 const [claimId,claimSecret]=code.split('.');
 assert.match(claimSecret,/^[A-Za-z0-9_-]{43}$/);
 const url=await evaluate("document.getElementById('checkout').href");
 assert.ok(!url.includes(claimSecret));
 assert.equal(new URL(url).searchParams.get('checkout[custom][statemotion_claim_id]'),claimId);
 // Do not click checkout. Simulate provider's signed webhook via local fixture.
 await evaluate("document.getElementById('claim').click();true");
 await until("document.getElementById('status').textContent.includes('has not verified payment')");
 assert.equal(await evaluate("document.getElementById('license-key').value"),'');
 const raw=JSON.stringify({meta:{event_name:'order_created',custom_data:{statemotion_claim_id:claimId}},
   data:{type:'orders',id:'1001',attributes:{store_id:1,customer_id:10,status:'paid',total:200,refunded:false,refunded_amount:0,
   test_mode:true,first_order_item:{variant_id:2,test_mode:true}}}});
 const webhook=await fetch(base+'/v1/webhooks/lemonsqueezy',{method:'POST',headers:{'content-type':'application/json','x-event-name':'order_created',
 'x-signature':createHmac('sha256',secret).update(raw).digest('hex')},body:raw});
 assert.equal(webhook.status,200);
 await evaluate("document.getElementById('claim').click();true");
 await until("document.getElementById('status').textContent==='Verified license is ready. Keep your key private.'");
 const key=await evaluate("document.getElementById('license-key').value");
 assert.match(key,/^SM1-/);
 assert.equal(store.activate({licenseKey:key,deviceId:'a'.repeat(64)}).lease.startsWith('SM1.'),true);
 assert.equal(await evaluate("localStorage.length+sessionStorage.length"),0);
 assert.equal(await evaluate("document.cookie"),'');
 await evaluate("document.getElementById('erase').click();true");
 assert.equal(await evaluate("document.getElementById('license-key').value+document.getElementById('claim-code').value"),'');
 console.log('Actual Chromium + local HTTP/SQLite: reviewed operator issue, private code, pending payment rejection, synthetic signed webhook, claim, activation, clear. No external checkout/payment.');
 await send('Browser.close').catch(()=>{});
}finally{
 socket?.close();if(chrome.exitCode===null){chrome.kill();await Promise.race([once(chrome,'close'),wait(3000)]);}
 server.close();server.closeAllConnections();await once(server,'close');db.close();
 rmSync(temp,{recursive:true,force:true});
}
