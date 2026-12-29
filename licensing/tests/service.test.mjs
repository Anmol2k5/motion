import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHmac, generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const repo=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
import { once } from 'node:events';
import { spawnSync, spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { parseEnv } from 'node:util';
import { configFromEnvironment } from '../server.mjs';
import { preflight, parsePeImports } from '../scripts/build-activation.mjs';
import { openDatabase } from '../db.mjs';
import { createStore } from '../store.mjs';
import { createLicenseServer } from '../http.mjs';
import { createSigner, verifyLease } from '../lease.mjs';

const A = 'a'.repeat(64), B = 'b'.repeat(64), C = 'c'.repeat(64);
const uid = () => randomBytes(32).toString('hex');
const clockStart = 1800000000;
const newToken = () => randomBytes(32).toString('base64url');
const keys = () => generateKeyPairSync('ed25519');

function fixture({ dbFile = ':memory:', time = clockStart, testMode = true, options = {}, limits, credentials } = {}) {
  const db = openDatabase(dbFile);
  const creds = credentials ?? { keySeed: randomBytes(32), signing: { privateKey: keys().privateKey, kid: 'test-v1' }, adminToken: newToken(), paymentSecret: newToken() };
  let now = time;
  const payments = { secret: creds.paymentSecret, checkoutUrl: 'https://statemotion-example.lemonsqueezy.com/checkout/buy/8b19d1a6-5413-4e50-a239-bf489e6d934e', storeId: 314, variantId: 271, testMode };
  const config = { offlineSeconds: 600, trialSeconds: 900, deviceLimit: 2, payments, ...options };
  const store = createStore({ db, signing: creds.signing, keySeed: creds.keySeed, clock: () => now, config });
  const srv = createLicenseServer({ store, adminToken: creds.adminToken, limits });
  const start = async () => {
    srv.listen(0, '127.0.0.1');
    await once(srv, 'listening');
    return 'http://127.0.0.1:' + srv.address().port;
  };
  return {
    db, store, start, creds, srv, config, get now() { return now; }, advance: seconds => { now += seconds; },
    verify: (token, device, wall = now, highWater = 0) => verifyLease(token,
      { publicKeys: { 'test-v1': store.publicSigningKey.rawPublicKey }, deviceId: device, now: wall, highWater }),
    close: async () => {
      if (srv.listening) { srv.close(); srv.closeAllConnections(); await once(srv, 'close'); }
      db.close();
    },
  };
}
async function api(base, path, body = {}, headers = {}) {
  const res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body) });
  const value = await res.json();
  assert.equal(res.headers.get('cache-control'), 'no-store');
  return { status: res.status, value };
}
function adminHeader(f) { return { authorization: 'Bearer ' + f.creds.adminToken }; }
async function admin(f, base, route, body) { return api(base, '/v1/admin/' + route, body, adminHeader(f)); }
function webhookPayload(f, id, event, claimId, overrides = {}, metaOverrides = {}) {
  const refund = event === 'order_refunded';
  return JSON.stringify({
    meta: { event_name: event, ...(claimId ? { custom_data: { statemotion_claim_id: claimId } } : {}), ...metaOverrides },
    data: { type: 'orders', id, attributes: {
      store_id: f.config.payments.storeId, customer_id: 99, status: refund ? 'refunded' : 'paid',
      total: 200, refunded: refund, refunded_amount: refund ? 200 : 0, test_mode: true,
      first_order_item: { variant_id: f.config.payments.variantId, test_mode: true }, ...overrides,
    }},
  });
}
async function webhook(f, base, raw, name, signature) {
  const sig = signature ?? createHmac('sha256', f.creds.paymentSecret).update(raw).digest('hex');
  return api(base, '/v1/webhooks/lemonsqueezy', raw, { 'x-signature': sig, 'x-event-name': name });
}

test('actual HTTP activation, stable renew, seat cap, deactivation and transfer', async () => {
  const f = fixture(); const base = await f.start();
  try {
    const unauth = await api(base, '/v1/admin/issue');
    assert.equal(unauth.status, 401);
    const issue = await admin(f, base, 'issue', { deviceLimit: 2 });
    assert.equal(issue.status, 200);
    const key = issue.value.licenseKey;
    const activate = d => api(base, '/v1/activate', { licenseKey: key, deviceId: d });
    const first = await activate(A);
    const second = await activate(B);
    assert.equal(first.status, 200); assert.equal(second.status, 200);
    assert.equal((await activate(A)).value.activationToken, first.value.activationToken);
    assert.equal(f.verify(first.value.lease, A).kind, 'paid');
    assert.equal(f.verify(first.value.lease, B).reason, 'wrong-device');
    assert.equal((await activate(C)).value.error.code, 'DEVICE_LIMIT');
    const badRenew = await api(base, '/v1/renew', { activationToken: first.value.activationToken, deviceId: B });
    assert.equal(badRenew.status, 401);
    const old = first.value.expiresAt;
    f.advance(120);
    const renewed = await api(base, '/v1/renew', { activationToken: first.value.activationToken, deviceId: A });
    assert.equal(renewed.status, 200); assert.equal(renewed.value.activationToken, first.value.activationToken);
    assert.equal(renewed.value.expiresAt, old + 120);
    const deact = () => api(base, '/v1/deactivate', { activationToken: first.value.activationToken, deviceId: A });
    assert.deepEqual((await deact()).value, { deactivated: true });
    assert.equal((await deact()).status, 200);
    assert.equal((await api(base,'/v1/renew',{activationToken:first.value.activationToken,deviceId:A})).value.error.code,'ACTIVATION_INACTIVE');
    const moved = await activate(C); assert.equal(moved.status, 200);
    assert.equal((await activate(A)).value.error.code, 'DEVICE_LIMIT');
    await api(base, '/v1/deactivate', { activationToken: moved.value.activationToken, deviceId:C });
    assert.notEqual((await activate(A)).value.activationToken, first.value.activationToken);
    const inspect = await admin(f, base, 'inspect', { licenseId: issue.value.licenseId });
    assert.equal(inspect.value.activations.filter(a => a.active === 1).length, 2);
    assert.equal(JSON.stringify(inspect.value).includes(key), false);
    assert.equal(JSON.stringify(inspect.value).includes(first.value.activationToken), false);
  } finally { await f.close(); }
});

test('revocation, expiry and audited support recovery deny old credentials', async () => {
  const f = fixture(); const base = await f.start();
  try {
    const issued = (await admin(f, base, 'issue', { deviceLimit: 1, expiresAt: f.now + 700 })).value;
    const active = (await api(base, '/v1/activate', { licenseKey: issued.licenseKey, deviceId: A })).value;
    const recovered = (await admin(f, base, 'recover', { licenseId: issued.licenseId })).value;
    assert.notEqual(recovered.licenseKey, issued.licenseKey);
    assert.equal((await api(base, '/v1/activate', { licenseKey: issued.licenseKey, deviceId: A })).status, 401);
    assert.equal((await api(base, '/v1/renew', { activationToken: active.activationToken, deviceId: A })).status, 403);
    const newGrant = (await api(base, '/v1/activate', { licenseKey: recovered.licenseKey, deviceId: A })).value;
    await admin(f, base, 'update', { licenseId: issued.licenseId, status: 'revoked' });
    assert.equal((await api(base, '/v1/renew', { activationToken: newGrant.activationToken, deviceId: A })).value.error.code, 'LICENSE_INACTIVE');
    // Offline revocation remains bounded by a previously signed lease's expiry.
    assert.equal(f.verify(newGrant.lease, A).valid, true);
    f.advance(600); assert.equal(f.verify(newGrant.lease, A).reason, 'expired');
    await admin(f, base, 'update', { licenseId: issued.licenseId, status:'active' });
    const last = await api(base,'/v1/renew',{activationToken:newGrant.activationToken,deviceId:A});
    assert.equal(last.value.expiresAt, issued.expiresAt);
    f.advance(100);
    assert.equal((await api(base,'/v1/renew',{activationToken:newGrant.activationToken,deviceId:A})).value.error.code,'EXPIRED');
    const audit = (await admin(f, base, 'audit', {})).value.events;
    assert.ok(audit.some(e => e.action === 'license.recovered'));
    assert.ok(audit.some(e => e.action === 'license.updated'));
    assert.equal(JSON.stringify(audit).includes(recovered.licenseKey), false);
  } finally { await f.close(); }
});

test('trial is device-scoped, lease bounded by trial end and not reset by deactivation', async () => {
  const f = fixture(); const base = await f.start();
  try {
    const first = (await api(base, '/v1/trial', { deviceId: A })).value;
    assert.equal(f.verify(first.lease,A).kind,'trial');
    assert.equal((await api(base, '/v1/trial', { deviceId: A })).value.activationToken,first.activationToken);
    f.advance(500);
    await api(base,'/v1/deactivate',{activationToken:first.activationToken,deviceId:A});
    const resumed = (await api(base,'/v1/trial',{deviceId:A})).value;
    assert.notEqual(resumed.activationToken,first.activationToken);
    assert.equal(resumed.expiresAt,clockStart+900);
    f.advance(400);
    assert.equal((await api(base,'/v1/trial',{deviceId:A})).value.error.code,'EXPIRED');
    assert.equal(f.verify(resumed.lease,A).reason,'expired');
    assert.equal((await api(base,'/v1/trial',{deviceId:B})).status,200);
  } finally { await f.close(); }
});

test('authentic webhook + private checkout claim, exactly one license across deliveries and no credential egress', async () => {
  const f = fixture(); const base = await f.start();
  try {
    const checkout = (await api(base,'/v1/checkout')).value;
    const url = new URL(checkout.checkoutUrl);
    assert.equal(url.searchParams.get('checkout[custom][statemotion_claim_id]'),checkout.claimId);
    assert.equal(checkout.checkoutUrl.includes(checkout.claimSecret),false);
    const claim = secret => api(base,'/v1/claim',{claimId:checkout.claimId,claimSecret:secret});
    assert.equal((await claim(checkout.claimSecret)).value.error.code,'PAYMENT_PENDING');
    const body = webhookPayload(f,'401','order_created',checkout.claimId);
    assert.equal((await webhook(f,base,body,'order_created','0'.repeat(64))).status,401);
    assert.equal((await webhook(f,base,body,'order_refunded')).status,400);
    assert.equal((await webhook(f,base,body,'order_created')).status,200);
    assert.equal((await webhook(f,base,body,'order_created')).value.duplicate,true);
    const replayWithWhitespace = await webhook(f,base,body+'\n','order_created');
    assert.equal(replayWithWhitespace.status,200);
    assert.equal(f.db.prepare("SELECT count(*) AS n FROM licenses WHERE kind='paid'").get().n,1);
    assert.equal((await claim(newToken())).status,401);
    const fulfilled = (await claim(checkout.claimSecret)).value;
    assert.match(fulfilled.licenseKey,/^SM1-/);
    assert.equal((await claim(checkout.claimSecret)).value.licenseKey,fulfilled.licenseKey);
    const order = (await admin(f,base,'order',{orderId:'401'})).value;
    assert.ok(order.license_id);
    assert.equal(JSON.stringify(order).includes(fulfilled.licenseKey),false);
    const recovery = (await admin(f,base,'recover',{licenseId:order.license_id})).value;
    assert.notEqual(recovery.licenseKey,fulfilled.licenseKey);
    assert.equal((await claim(checkout.claimSecret)).status,401);
  } finally { await f.close(); }
});

test('refund and out-of-order webhook tombstones fail closed; foreign events rejected', async () => {
  const f=fixture();const base=await f.start();
  try {
    const payment = (id, name, claimId, attrs) => webhook(f,base,webhookPayload(f,id,name,claimId,attrs),name);
    const c=(await api(base,'/v1/checkout')).value;
    assert.equal((await payment('401','order_created',c.claimId,{store_id:7})).status,400);
    assert.equal((await payment('401','order_created',c.claimId,{first_order_item:{variant_id:4,test_mode:true}})).status,400);
    assert.equal((await payment('401','order_created',c.claimId,{test_mode:false})).status,400);
    assert.equal((await payment('401','order_created',c.claimId,{status:'pending'})).status,400);
    for (const total of [undefined, null, '200', 0, -1, 0.1, Number.MAX_SAFE_INTEGER + 1]) {
      assert.equal((await payment('401','order_created',c.claimId,{total})).status,400);
    }
    assert.equal(f.db.prepare("SELECT count(*) AS n FROM licenses WHERE kind='paid'").get().n,0);
    await payment('401','order_created',c.claimId);
    const key=(await api(base,'/v1/claim',{claimId:c.claimId,claimSecret:c.claimSecret})).value.licenseKey;
    const grant=(await api(base,'/v1/activate',{licenseKey:key,deviceId:A})).value;
    await payment('401','order_refunded',c.claimId,{status:'partial_refund',refunded:false,refunded_amount:50});
    assert.equal((await api(base,'/v1/renew',{activationToken:grant.activationToken,deviceId:A})).status,403);
    await payment('401','order_refunded',c.claimId);
    const order=(await admin(f,base,'order',{orderId:'401'})).value;
    assert.equal(order.status,'refunded');
    assert.equal((await admin(f,base,'update',{licenseId:order.license_id,status:'active'})).status,403);
    await payment('402','order_refunded',undefined);
    await payment('402','order_created',undefined);
    assert.equal((await admin(f,base,'order',{orderId:'402'})).value.license_id,null);
    assert.equal((await api(base,'/v1/claim',{claimId:c.claimId,claimSecret:c.claimSecret})).status,403);
    assert.equal(f.db.prepare("SELECT count(*) AS n FROM licenses WHERE kind='paid'").get().n,1);
  } finally {await f.close();}
});

test('unclaimed paid order is recorded without releasing a key; support recovery and expired claims are safe',async()=>{
  const f=fixture();const base=await f.start();
  try{
    const c=(await api(base,'/v1/checkout')).value;
    f.advance(86400);
    assert.equal((await webhook(f,base,webhookPayload(f,'500','order_created',c.claimId),'order_created')).status,200);
    assert.equal((await api(base,'/v1/claim',{claimId:c.claimId,claimSecret:c.claimSecret})).status,410);
    const order=(await admin(f,base,'order',{orderId:'500'})).value;
    assert.ok(order.license_id);
    const recovery=(await admin(f,base,'recover',{licenseId:order.license_id})).value;
    assert.equal((await api(base,'/v1/activate',{licenseKey:recovery.licenseKey,deviceId:A})).status,200);
  }finally{await f.close();}
});

test('SQLite survives restart; secrets not present as plaintext in persisted database', async() => {
  const dir=mkdtempSync(join(tmpdir(),'sm-license-db-'));const file=join(dir,'licenses.db');
  let f=fixture({dbFile:file});
  try {
    const issued=f.store.adminIssue({});
    const grant=f.store.activate({licenseKey:issued.licenseKey,deviceId:A});
    const creds=f.creds;
    await f.close();
    assert.equal(readFileSync(file).includes(Buffer.from(issued.licenseKey)),false);
    assert.equal(readFileSync(file).includes(Buffer.from(grant.activationToken)),false);
    f=fixture({dbFile:file,credentials:creds,time:clockStart+60});
    const renewed=f.store.renew({activationToken:grant.activationToken,deviceId:A});
    assert.equal(renewed.activationToken,grant.activationToken);
    assert.equal(f.verify(renewed.lease,A).valid,true);
    assert.equal(f.db.prepare('PRAGMA user_version').get().user_version,1);
  } finally { await f.close();rmSync(dir,{recursive:true,force:true}); }
});

test('strict HTTP inputs, query secret refusal, admin auth and per-IP persisted rate limit', async() => {
  const f=fixture({limits:{user:3,admin:3}});const base=await f.start();
  try{
    const health=await fetch(base+'/healthz');assert.equal(health.status,200);
    assert.equal((await api(base,'/v1/activate?licenseKey=x')).status,404);
    assert.equal((await api(base,'/v1/admin/issue',{}, {'authorization':'Bearer '+newToken()})).status,401);
    assert.equal((await api(base,'/v1/activate',{licenseKey:'SM1-'+newToken(),deviceId:A,admin:true})).status,400);
    assert.equal((await api(base,'/v1/trial',{deviceId:A},{'content-type':'text/plain'})).status,415);
    assert.equal((await api(base,'/v1/trial','{"deviceId":"'+A+'","extra":"'+('x'.repeat(65536))+'"}')).status,413);
    assert.equal((await api(base,'/v1/trial',{deviceId:A},{'x-forwarded-for':'1.2.3.4'})).status,429);
    f.advance(61);
    assert.equal((await api(base,'/v1/trial',{deviceId:A})).status,200);
  }finally{await f.close();}
});

test('lease rejects tampering, wrong key, malformed canonical encoding, future and rollback', () => {
  const p=keys();const signer=createSigner({privateKey:p.privateKey,kid:'fixture'});
  const token=signer.issue({licenseId:randomUUID(),activationId:randomUUID(),deviceId:A,kind:'paid',issuedAt:clockStart,expiresAt:clockStart+600});
  const check=(t,opts={})=>verifyLease(t,{publicKeys:{fixture:signer.publicKey},deviceId:A,now:clockStart,...opts});
  assert.equal(check(token).valid,true);
  assert.equal(check(token,{deviceId:B}).reason,'wrong-device');
  assert.equal(check(token,{now:clockStart-301}).reason,'not-yet-valid');
  assert.equal(check(token,{now:clockStart-1000,highWater:clockStart+600}).reason,'expired');
  assert.equal(check(token,{publicKeys:{fixture:createSigner({privateKey:keys().privateKey,kid:'fixture'}).publicKey}}).reason,'invalid-lease');
  const [v,payload,sig]=token.split('.');
  assert.equal(check([v,payload,sig.slice(0,10)+(sig[10]==='A'?'B':'A')+sig.slice(11)].join('.')).valid,false);
  assert.equal(check(token+'=').valid,false);
  assert.equal(check('SM2.'+payload+'.'+sig).valid,false);
  assert.equal(check([v,payload+'.',sig].join('.')).valid,false);
  assert.throws(()=>signer.issue({licenseId:randomUUID(),activationId:randomUUID(),deviceId:A,kind:'paid',issuedAt:clockStart,expiresAt:clockStart+31*86400}));
});

test('development initialization, executable server startup and security preflight', async () => {
  const parent=mkdtempSync(join(tmpdir(),'sm-license-start-'));
  const dir=join(parent,'new');
  let child;
  try {
    const init=spawnSync(process.execPath,['licensing/scripts/init-dev.mjs',dir],{cwd:repo,encoding:'utf8',timeout:10000});
    assert.equal(init.status,0,init.stderr);
    assert.ok(!init.stdout.includes(readFileSync(join(dir,'dev-admin-token.txt'),'utf8').trim()));
    const repeat=spawnSync(process.execPath,['licensing/scripts/init-dev.mjs',dir],{cwd:repo,encoding:'utf8',timeout:10000});
    assert.notEqual(repeat.status,0);
    const env=parseEnv(readFileSync(join(dir,'server.env'),'utf8'));
    const config=configFromEnvironment(env);
    assert.equal(config.host,'127.0.0.1');assert.equal(config.keySeed.length,32);
    assert.throws(()=>configFromEnvironment({...env,NODE_ENV:'production'}),/HTTPS/);
    assert.throws(()=>configFromEnvironment({...env,SM_LICENSE_HOST:'0.0.0.0'}),/HTTPS/);
    if(process.platform!=='win32'){
      const seed=env.SM_LICENSE_SEED_FILE;chmodSync(seed,0o644);
      assert.throws(()=>configFromEnvironment(env),/permissions/);chmodSync(seed,0o600);
    }
    assert.equal(preflight({platform:'linux',env:{}}).ready,false);
    assert.deepEqual(parsePeImports('KERNEL32.dll\n    WINHTTP.dll\n  Kernel32.dll'),['kernel32.dll','winhttp.dll']);
    assert.throws(()=>parsePeImports('not a PE dump'));
    const portReservation=createServer();portReservation.listen(0,'127.0.0.1');await once(portReservation,'listening');
    const port=portReservation.address().port;portReservation.close();await once(portReservation,'close');
    child=spawn(process.execPath,['licensing/server.mjs'],{cwd:repo,env:{PATH:process.env.PATH,...env,SM_LICENSE_PORT:String(port)},stdio:'pipe'});
    const ready=Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw new Error('Server exited before startup')})]);
    const timer=setTimeout(()=>child.kill(),10000);
    try{await ready;}finally{clearTimeout(timer);}
    const base='http://127.0.0.1:'+port;
    const health=await fetch(base+'/healthz');assert.equal(health.status,200);
    const issue=await api(base,'/v1/admin/issue',{}, {authorization:'Bearer '+config.adminToken});
    assert.equal(issue.status,200);
    assert.equal((await api(base,'/v1/activate',{licenseKey:issue.value.licenseKey,deviceId:A})).status,200);
  }finally{
    if(child&&child.exitCode===null){child.kill();await once(child,'exit');}
    rmSync(parent,{recursive:true,force:true});
  }
});

test('active seats remain visible and manageable after more than 100 device transfers', async () => {
  const f = fixture();
  try {
    const {licenseId,licenseKey} = f.store.adminIssue({deviceLimit:2});
    f.store.activate({licenseKey,deviceId:A});
    for (let i=0;i<101;i++) {
      f.advance(1);
      const {activationToken} = f.store.activate({licenseKey,deviceId:B});
      f.store.deactivate({activationToken,deviceId:B});
    }
    const {activations} = f.store.adminInspect({licenseId});
    assert.equal(activations.length,100);
    assert.equal(activations[0].device_id,A);
    assert.equal(activations[0].active,1);
    f.store.adminDeactivate({licenseId,activationId:activations[0].id});
    assert.ok(f.store.adminInspect({licenseId}).activations.every(a=>!a.active));
  } finally { await f.close(); }
});

test('read-only merchant reconciliation checks paid order, linked activation and signed lease', async()=>{
  const {checkOrder}=await import('../scripts/verify-paid-order.mjs');
  const f=fixture({testMode:false});
  try {
    const checkout=f.store.checkout();
    const raw=Buffer.from(webhookPayload(f,'701','order_created',checkout.claimId,{
      test_mode:false,total:100,first_order_item:{variant_id:271,test_mode:false}
    }));
    f.store.webhook({raw,eventHeader:'order_created',signature:createHmac('sha256',f.creds.paymentSecret).update(raw).digest('hex')});
    const {licenseKey}=f.store.claim(checkout);
    const {activationToken,lease}=f.store.activate({licenseKey,deviceId:A});
    const inputs={orderId:'701',storeId:314,variantId:271,deviceId:A,lease,
      publicKeys:{'test-v1':f.store.publicSigningKey.rawPublicKey}};
    const check=(changes={},attributes={})=>checkOrder(f.db,{...inputs,...changes},'dummy',async(url,opts)=>{
      assert.equal(url,'https://api.lemonsqueezy.com/v1/orders/701');
      assert.equal(opts.redirect,'error');
      const order=JSON.parse(raw);
      Object.assign(order.data.attributes,attributes);
      return {ok:true,json:async()=>order};
    },f.now);
    const before=f.db.prepare('SELECT total_changes() AS n').get().n;
    assert.equal((await check()).activePaidLease,true);
    for(const attrs of [{test_mode:true},{total:0},{refunded:true},{customer_id:42},{store_id:99}])
      await assert.rejects(check({},attrs));
    await assert.rejects(check({deviceId:B}));
    assert.equal(f.db.prepare('SELECT total_changes() AS n').get().n,before);
    f.store.deactivate({activationToken,deviceId:A});
    await assert.rejects(check());
  } finally {await f.close();}
});
