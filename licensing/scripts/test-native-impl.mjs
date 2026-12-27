import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { spawnSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { openDatabase } from '../db.mjs';
import { createStore } from '../store.mjs';
import { createLicenseServer } from '../http.mjs';
import assert from 'node:assert/strict';
import { createSigner, payloadFor } from '../lease.mjs';
import { HybridNativeLicensePort } from '../../src/statemotion/panel/src/licensing/hostLicense.ts';
import { LicenseController } from '../../src/statemotion/panel/src/licensing/licenseController.ts';
import { HttpLicenseRequests } from '../../src/statemotion/panel/src/licensing/licenseClient.ts';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const tmp=mkdtempSync(join(tmpdir(),'sm-license-native-'));
const cxx=process.env.CXX || 'g++';
const now=Math.floor(Date.now()/1000);
function run(cmd,args,expected=0) {
  const child=spawnSync(cmd,args,{encoding:'utf8',timeout:120000,maxBuffer:2**20});
  if(child.error)throw child.error;
  assert.equal(child.status,expected,child.stdout+'\n'+child.stderr);
  return child.stdout.trim();
}
try {
  const kp=generateKeyPairSync('ed25519');
  const signer=createSigner({privateKey:kp.privateKey,kid:'native-fixture'});
  const pub=Buffer.from(signer.publicKey,'base64url').toString('hex');
  writeFileSync(join(tmp,'statemotion_release_pins.hpp'),'#pragma once\n'+
    '#define STATEMOTION_LICENSE_KID "native-fixture"\n'+
    '#define STATEMOTION_LICENSE_PUBLIC_KEY_HEX "'+pub+'"\n');
  const compile=(name,output)=>run(cxx,['-std=c++17','-Wall','-Wextra','-Werror',
    '-DSTATEMOTION_COMMERCIAL_LICENSE','-I'+tmp,join(root,'native',name),'-lcrypto',...(name==='license_tool.cpp'?['-lcurl']:[]),'-pthread','-o',output]);
  const utility=join(tmp,'license-tool');
  compile('license_tool.cpp',utility);
  const installation=join(tmp,'installation');
  const devArgs=['--dev-state-dir',installation];
  const deviceId=run(utility,[...devArgs,'device-id']);
  assert.match(deviceId,/^[a-f0-9]{64}$/);
  assert.equal(run(utility,[...devArgs,'device-id']),deviceId);
  assert.equal(run(utility,[...devArgs,'inspect']),'watermark');
  const claims={licenseId:randomUUID(),activationId:randomUUID(),deviceId,kind:'paid',issuedAt:now,expiresAt:now+600};
  const fixtures={
    'device.txt':deviceId,'now.txt':String(now),'paid.txt':signer.issue(claims),
    'trial.txt':signer.issue({...claims,kind:'trial'}),
    'wrong.txt':signer.issue({...claims,deviceId:'b'.repeat(64)}),
    'expired.txt':signer.issue({...claims,issuedAt:now-1000,expiresAt:now-1}),
  };
  const goodPayload=payloadFor({...claims,kid:'native-fixture'});
  const malformed=Buffer.from(goodPayload.toString().replace('paid\n','debug\n'));
  const overlong=Buffer.from(goodPayload.toString().replace(String(now+600)+'\n',String(now+31*86400)+'\n'));
  for(const [file,payload] of [['signed-malformed.txt',malformed],['signed-overlong.txt',overlong]]) {
    fixtures[file]='SM1.'+payload.toString('base64url')+'.'+sign(null,payload,kp.privateKey).toString('base64url');
  }
  for(const [name,data] of Object.entries(fixtures))writeFileSync(join(tmp,name),data);
  assert.equal(run(utility,[...devArgs,'install',join(tmp,'paid.txt')]),'licensed');
  assert.equal(run(utility,[...devArgs,'inspect']),'licensed');
  const state=readFileSync(join(installation,'installation.dat'));
  for(const name of ['wrong.txt','expired.txt','signed-malformed.txt','signed-overlong.txt']) {
    run(utility,[...devArgs,'install',join(tmp,name)],5);
    assert.deepEqual(readFileSync(join(installation,'installation.dat')),state);
  }
  const nativeTest=join(tmp,'native-test');
  compile('license_native_test.cpp',nativeTest);
  const bridgeCli=join(tmp,'panel-bridge-test');
  compile('panel_bridge_test_cli.cpp',bridgeCli);
  const nativeBridgeDir=join(tmp,'panel-installation');
  const call=(request,dir=nativeBridgeDir)=>{
    const child=spawnSync(bridgeCli,[dir],{encoding:'utf8',input:request,timeout:5000,maxBuffer:8192});
    assert.equal(child.status,0,child.stderr);
    assert.ok(!child.stdout.includes('SMA1-'));
    return child.stdout.trim();
  };
  const nativePort=new HybridNativeLicensePort({panelLicenseCommand:call,licenseServiceOrigin:()=>''});
  const panelDevice=await nativePort.deviceId();
  assert.equal(await nativePort.deviceId(),panelDevice);
  assert.deepEqual(await nativePort.inspect(panelDevice),{status:'inactive'});
  assert.equal(JSON.parse(call('SM-PANEL1\n../../escape\n\n\n')).code,'Input');
  assert.equal(JSON.parse(call('SM-PANEL1\nclear\n'+'b'.repeat(64)+'\n'+fixtures['paid.txt']+'\n')).code,'Conflict');
  const panelLease=signer.issue({...claims,deviceId:panelDevice});
  await nativePort.installLease(panelDevice,panelLease);
  assert.equal(run(bridgeCli,[nativeBridgeDir,'render-gate']),'licensed');
  assert.equal((await nativePort.inspect(panelDevice,panelLease)).matchesLease,true);
  assert.equal((await nativePort.inspect(panelDevice,fixtures['paid.txt'])).matchesLease,false);
  await assert.rejects(()=>nativePort.installLease(panelDevice,fixtures['paid.txt']));
  assert.equal(run(bridgeCli,[nativeBridgeDir,'render-gate']),'licensed');
  const otherLease=signer.issue({...claims,deviceId:panelDevice,activationId:randomUUID()});
  await assert.rejects(()=>nativePort.clearLease(panelDevice,otherLease));
  assert.equal(run(bridgeCli,[nativeBridgeDir,'render-gate']),'licensed');
  await nativePort.clearLease(panelDevice,panelLease);
  await nativePort.clearLease(panelDevice,panelLease); // idempotent after local release
  assert.equal(run(bridgeCli,[nativeBridgeDir,'render-gate']),'watermark');
  console.log('Actual C++ panel bridge protocol, signed lease import, rejection, shared render-gate and clear passed.');
  console.log(run(nativeTest,[tmp]));
  assert.equal(run(utility,[...devArgs,'clear']),'cleared-locally (server seat not released)');
  assert.equal(run(utility,[...devArgs,'inspect']),'watermark');
  assert.equal(run(utility,[...devArgs,'install',join(tmp,'trial.txt')]),'trial');
  assert.equal(run(utility,[...devArgs,'inspect']),'trial');
  // Reject an insecure directory/file rather than changing its permissions or
  // silently overwriting invalid stored state.
  const reopened=readFileSync(join(installation,'installation.dat'));
  writeFileSync(join(installation,'installation.dat'),'invalid');
  run(utility,[...devArgs,'device-id'],4);
  assert.equal(readFileSync(join(installation,'installation.dat'),'utf8'),'invalid');
  writeFileSync(join(installation,'installation.dat'),reopened);
  console.log('Native activation utility lifecycle passed (Linux development store; Windows DPAPI and Premiere not exercised).');

  const db=openDatabase(':memory:');
  const store=createStore({db,signing:{privateKey:kp.privateKey,kid:'native-fixture'},keySeed:randomBytes(32),
    config:{deviceLimit:1,offlineSeconds:600,trialSeconds:600}});
  const server=createLicenseServer({store,adminToken:randomBytes(32).toString('base64url')});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const devBase='http://127.0.0.1:'+server.address().port;
  async function utilityCall(dir,cmd,input='',status=0,base=devBase) {
    const child=spawn(utility,['--dev-state-dir',dir,'--dev-api-base',base,cmd],{stdio:'pipe'});
    let stdout='',stderr='';
    const timer=setTimeout(()=>child.kill(),20000);
    child.stdout.on('data',c=>{stdout+=c;});child.stderr.on('data',c=>{stderr+=c;});
    child.stdin.end(input);
    try {
      const [code]=await once(child,'close');
      assert.equal(code,status,stdout+'\n'+stderr);
      if(input)assert.ok(!stdout.includes(input.trim())&&!stderr.includes(input.trim()));
      assert.ok(!stdout.includes('SMA1-')&&!stderr.includes('SMA1-'));
      return stdout.trim();
    } finally {clearTimeout(timer);}
  }
  try {
    // Real TS controller -> fixed loopback HTTP service -> C++ bridge ->
    // protected Linux fixture store -> independent native render gate.
    // Only UXP host secureStorage/addon ABI and Windows DPAPI remain fixtures/unrun.
    const panelPurchase=store.adminIssue({deviceLimit:1});
    let cache=null;
    const memoryStore={read:async()=>cache,write:async a=>{cache=a;},remove:async()=>{cache=null;}};
    const requests=new HttpLicenseRequests(devBase,{allowDevelopmentHttpLoopback:true});
    const controller=new LicenseController(memoryStore,nativePort,requests);
    await controller.check();assert.equal(controller.snapshot().phase,'inactive');
    await controller.activate(panelPurchase.licenseKey);assert.equal(controller.snapshot().phase,'verified');
    assert.ok(cache.grant.activationToken);
    assert.ok(!readFileSync(join(nativeBridgeDir,'installation.dat')).includes(Buffer.from(panelPurchase.licenseKey)));
    assert.equal(run(bridgeCli,[nativeBridgeDir,'render-gate']),'licensed');
    const restored=new LicenseController(memoryStore,nativePort,requests);
    await restored.check();assert.equal(restored.snapshot().phase,'verified');
    await restored.renew();assert.equal(restored.snapshot().phase,'verified');
    await restored.deactivate();assert.equal(restored.snapshot().phase,'inactive');
    assert.equal(run(bridgeCli,[nativeBridgeDir,'render-gate']),'watermark');
    assert.equal(cache,null);
    await restored.trial();assert.equal(restored.snapshot().phase,'verified');
    assert.equal(run(bridgeCli,[nativeBridgeDir,'render-gate']),'trial');
    await restored.deactivate();assert.equal(run(bridgeCli,[nativeBridgeDir,'render-gate']),'watermark');
    console.log('TS licensing controller -> real HTTP/SQLite -> actual C++ bridge -> independent render gate: activate/reopen/renew/deactivate/trial passed.');
    const purchase=store.adminIssue({deviceLimit:1});
    const onlineDir=join(tmp,'online-installation');
    const secondDir=join(tmp,'second-installation');
    assert.equal(await utilityCall(onlineDir,'activate',purchase.licenseKey+'\n'),'licensed');
    assert.equal(await utilityCall(onlineDir,'inspect'),'licensed');
    assert.equal(await utilityCall(onlineDir,'renew'),'licensed');
    assert.equal(await utilityCall(secondDir,'activate',purchase.licenseKey+'\n',7),'');
    const before=readFileSync(join(onlineDir,'installation.dat'));
    assert.equal(before.includes(Buffer.from(purchase.licenseKey)),false);
    assert.equal(await utilityCall(onlineDir,'renew','',7,'http://127.0.0.1:1'),'');
    assert.equal(await utilityCall(onlineDir,'inspect'),'licensed');
    assert.equal(await utilityCall(onlineDir,'deactivate'),'deactivated');
    assert.equal(await utilityCall(onlineDir,'inspect'),'watermark');
    assert.equal(await utilityCall(secondDir,'activate',purchase.licenseKey+'\n'),'licensed');
    store.adminUpdate({licenseId:purchase.licenseId,status:'revoked'});
    assert.equal(await utilityCall(secondDir,'renew','',7),'');
    assert.equal(await utilityCall(secondDir,'inspect'),'watermark');
    assert.equal(await utilityCall(onlineDir,'trial'),'trial');
    assert.equal(await utilityCall(onlineDir,'renew'),'trial');
    assert.equal(await utilityCall(onlineDir,'inspect'),'trial');
    assert.equal(await utilityCall(onlineDir,'deactivate'),'deactivated');
    assert.equal(await utilityCall(onlineDir,'inspect'),'watermark');
    console.log('Native CLI real loopback API: activate, device limit, renew, offline preservation, deactivate, transfer, revocation and trial passed.');
  } finally {server.close();server.closeAllConnections();await once(server,'close');db.close();}

} finally {rmSync(tmp,{recursive:true,force:true});}
