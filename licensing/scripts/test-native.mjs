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
