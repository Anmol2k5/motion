import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes,generateKeyPairSync } from 'node:crypto';
import { once } from 'node:events';
import { request } from 'node:http';
import { openDatabase } from '../db.mjs';
import { createStore } from '../store.mjs';
import {createLicenseServer} from '../http.mjs';
import {localPage} from '../pages.mjs';
const db=openDatabase(':memory:');
const store=createStore({db,signing:{privateKey:generateKeyPairSync('ed25519').privateKey,kid:'local-page'},keySeed:randomBytes(32)});
const adminToken=randomBytes(32).toString('base64url');
async function withServer(options,work){
 const server=createLicenseServer({store,adminToken,...options});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 try{await work(server.address().port);}
 finally{server.close();server.closeAllConnections();await once(server,'close');}
}
function raw(port,path,headers={}){
 return new Promise((resolve,reject)=>request({host:'127.0.0.1',port,path,method:'GET',headers},r=>{
    const chunks=[];r.on('data',c=>chunks.push(c));r.on('end',()=>resolve({status:r.statusCode,headers:r.headers,body:Buffer.concat(chunks).toString()}));
 }).on('error',reject).end());
}
test('operator and customer pages are opt-in, loopback/direct only with nonce CSP and no credential persistence',async()=>{
 try{
   await withServer({},async port=>{assert.equal((await raw(port,'/operator')).status,404);assert.equal((await raw(port,'/purchase')).status,404);});
   await withServer({enableLocalPages:true},async port=>{
     for(const page of ['/operator','/purchase']){
       const r=await raw(port,page);
       assert.equal(r.status,200);assert.equal(r.headers['cache-control'],'no-store');
       assert.equal(r.headers['referrer-policy'],'no-referrer');
       assert.equal(r.headers['x-frame-options'],'DENY');
       assert.match(r.headers['content-security-policy'],/default-src 'none'/);
       assert.match(r.headers['content-security-policy'],/connect-src 'self'/);
       const script=r.body.match(/<script nonce="([^"]+)">([\s\S]*?)<\/script>/);
       assert.ok(script);assert.ok(r.headers['content-security-policy'].includes("'nonce-"+script[1]+"'"));
       assert.doesNotThrow(()=>new Function(script[2]));
       assert.ok(!r.body.includes(adminToken));
       assert.ok(!/localStorage|sessionStorage|document\.cookie/.test(script[2]));
       assert.equal((await raw(port,page,{host:'malicious.example:'+port})).status,404);
       assert.equal((await raw(port,page,{'x-forwarded-for':'127.0.0.1'})).status,404);
       assert.equal((await raw(port,page+'?secret=ignored')).status,404);
     }
     const response=await fetch('http://127.0.0.1:'+port+'/v1/admin/issue',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
     assert.equal(response.status,401);
   });
   assert.throws(()=>createLicenseServer({store,adminToken,enableLocalPages:true,trustedProxy:'127.0.0.1'}));
   assert.throws(()=>localPage('other'));
 }finally{db.close();}
});
