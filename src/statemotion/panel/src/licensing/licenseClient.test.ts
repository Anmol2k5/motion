import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {HttpLicenseRequests,LicenseClientError,parseGrant} from './licenseClient.ts';

const deviceId='1'.repeat(64),licenseKey='SM1-'+'b'.repeat(43),activationToken='SMA1-'+'x'.repeat(43);
const lease='SM1.'+'z'.repeat(80)+'.'+'y'.repeat(86),expiresAt=2_000_000_000;
const grant={activationToken,lease,expiresAt};
let mode='normal',calls=0,redirected=0,sawRequest:unknown;
const server=createServer(async(req,res)=>{
  if(req.url==='/redirected'){redirected++;res.writeHead(200).end('{}');return;}
  calls++;
  assert.equal(req.method,'POST');assert.ok(!req.url?.includes('?'));assert.equal(req.headers.cookie,undefined);
  assert.equal(req.headers['content-type'],'application/json');
  let body='';for await(const part of req)body+=part;
  sawRequest=JSON.parse(body);
  if(mode==='redirect'){res.writeHead(307,{Location:'/redirected'}).end();return;}
  if(mode==='privateError'){res.writeHead(409,{'Content-Type':'application/json'}).end(JSON.stringify({error:{code:'DEVICE_LIMIT',message:licenseKey}}));return;}
  if(mode==='inactive'){res.writeHead(410).end(JSON.stringify({error:{code:'EXPIRED',message:activationToken}}));return;}
  if(mode==='bad'){res.writeHead(200).end(JSON.stringify({...grant,expiresAt:'tomorrow'}));return;}
  res.writeHead(200,{'Content-Type':'application/json'});
  res.end(JSON.stringify(req.url==='/v1/deactivate'?{deactivated:true}:grant));
});
await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
try{
  const origin='http://127.0.0.1:'+(server.address() as {port:number}).port;
  assert.throws(()=>new HttpLicenseRequests(origin),/unexpected response/);
  for(const candidate of ['http://example.com','https://evil.test/path','https://test:password@example.com','https://example.com/#x','https://example.com/?a=1'])assert.throws(()=>new HttpLicenseRequests(candidate));
  const api=new HttpLicenseRequests(origin,{allowDevelopmentHttpLoopback:true});
  assert.deepEqual(await api.activate(deviceId,licenseKey),grant);
  assert.deepEqual(sawRequest,{deviceId,licenseKey});
  assert.deepEqual(await api.trial(deviceId),grant);
  assert.deepEqual(sawRequest,{deviceId});
  assert.deepEqual(await api.renew(deviceId,activationToken),grant);
  assert.deepEqual(sawRequest,{deviceId,activationToken});
  await api.deactivate(deviceId,activationToken);
  assert.equal(calls,4);
  await assert.rejects(api.activate('bad-id',licenseKey),/valid StateMotion license key/);
  assert.equal(calls,4);
  mode='redirect';await assert.rejects(api.activate(deviceId,licenseKey),LicenseClientError);assert.equal(redirected,0);
  mode='privateError';await assert.rejects(api.activate(deviceId,licenseKey),e=>e instanceof LicenseClientError&&e.code==='Limit'&&!e.message.includes(licenseKey));
  mode='inactive';await assert.rejects(api.renew(deviceId,activationToken),e=>e instanceof LicenseClientError&&e.code==='Inactive'&&!e.message.includes(activationToken));
  mode='bad';await assert.rejects(api.renew(deviceId,activationToken),e=>e instanceof LicenseClientError&&e.code==='Protocol');
  const hanging=new HttpLicenseRequests('https://license.example.test',{timeoutMs:10,fetcher:()=>new Promise(()=>{})});
  await assert.rejects(hanging.trial(deviceId),e=>e instanceof LicenseClientError&&e.code==='Timeout');
  assert.throws(()=>parseGrant({...grant,lease:'SM1.abc.xyz'}));
  assert.throws(()=>parseGrant({...grant,expiresAt:Infinity}));
}finally{await new Promise<void>(r=>server.close(()=>r()));}
console.log('PASS loopback HTTP contract, exact POST fields, redirect refusal, bounded timeout, signed-envelope shape and sanitized errors');
