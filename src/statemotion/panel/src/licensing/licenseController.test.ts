import assert from 'node:assert/strict';
import {LicenseController,type NativeLicensePort,type NativeLicenseStatus} from './licenseController.ts';
import {UxpLicenseStore,type UxpSecureStorage} from './licenseStore.ts';
import {LicenseClientError,type LicenseRequests,type LicenseGrant} from './licenseClient.ts';

const deviceId='1'.repeat(64),key='SM1-'+'b'.repeat(43),token='SMA1-'+'x'.repeat(43);
const first={activationToken:token,lease:'SM1.'+'q'.repeat(80)+'.'+'w'.repeat(86),expiresAt:Math.floor(Date.now()/1000)+6000};
const next={...first,lease:'SM1.'+'a'.repeat(80)+'.'+'c'.repeat(86),expiresAt:first.expiresAt+1200};

let entries=new Map<string,string>(),failRead=false,failWrite=false,failRemove=false;
const secure:UxpSecureStorage={
  get length(){return entries.size;},key:i=>[...entries.keys()][i]??null,
  async setItem(k,v){if(failWrite)throw Error('secret should not surface');entries.set(k,v);},
  async getItem(k){if(failRead)throw Error(token);const value=entries.get(k);return value?new Uint8Array([...value].map(c=>c.charCodeAt(0))):null;},
  async removeItem(k){if(failRemove)throw Error('cannot remove');entries.delete(k);},
};
const store=new UxpLicenseStore(secure);
let calls=0,clears=0,nativeLease='',failInstall=false,failClear=false,failNetwork=false,invalidate=false,failRelease=false;
let kind:'paid'|'trial'='paid';
const native:NativeLicensePort={
  deviceId:async()=>deviceId,
  async installLease(d,lease){assert.equal(d,deviceId);if(failInstall)throw Error('Native unavailable');nativeLease=lease;},
  async inspect(d,expected):Promise<NativeLicenseStatus>{
    assert.equal(d,deviceId);if(!nativeLease)return {status:'inactive'};
    return {status:'verified',kind,expiresAt:nativeLease===first.lease?first.expiresAt:next.expiresAt,matchesLease:expected===undefined||expected===nativeLease};
  },
  async clearLease(d){assert.equal(d,deviceId);if(failClear)throw Error('Clear failed');clears++;nativeLease='';},
};
const requests:LicenseRequests={
  async activate(d,purchase){assert.equal(d,deviceId);assert.equal(purchase,key);calls++;kind='paid';return first;},
  async trial(d){assert.equal(d,deviceId);calls++;kind='trial';return first;},
  async renew(d,t){assert.equal(d,deviceId);assert.equal(t,token);calls++;if(invalidate)throw new LicenseClientError('Inactive');if(failNetwork)throw new LicenseClientError('Network');return next;},
  async deactivate(d,t){assert.equal(d,deviceId);assert.equal(t,token);calls++;if(failRelease)throw new LicenseClientError('Network');},
};
const controller=new LicenseController(store,native,requests);
await controller.check();assert.equal(calls,0);assert.equal(controller.snapshot().phase,'inactive');
failWrite=true;await controller.activate(key);assert.notEqual(controller.snapshot().phase,'verified');assert.equal(nativeLease,'');
failWrite=false;failInstall=true;await controller.activate(key);assert.equal(controller.snapshot().phase,'restore');assert.ok([...entries.values()][0].includes(token));assert.ok(![...entries.values()][0].includes(key));
failInstall=false;await controller.restore();assert.equal(controller.snapshot().phase,'verified');
let count=calls;failNetwork=true;await controller.renew();assert.equal(controller.snapshot().phase,'verified','temporary offline state preserves signed lease');assert.equal(calls,count+1);
failNetwork=false;await controller.renew();assert.equal(controller.snapshot().expiresAt,next.expiresAt);
failRelease=true;await controller.deactivate();assert.equal(nativeLease,'');assert.equal(controller.snapshot().phase,'release-pending');
assert.equal((await store.read())?.phase,'releasing');
const restart=new LicenseController(store,native,requests);await restart.check();assert.equal(restart.snapshot().canRestore,false);
await restart.restore();assert.equal(nativeLease,'');assert.equal(restart.snapshot().phase,'release-pending');
failRelease=false;failRemove=true;await restart.deactivate();assert.equal(restart.snapshot().phase,'release-pending');
failRemove=false;await restart.deactivate();assert.equal(restart.snapshot().phase,'inactive');assert.equal(await store.read(),null);
await restart.trial();assert.equal(restart.snapshot().heading,'Trial verified');
invalidate=true;failClear=true;await restart.renew();assert.equal((await store.read())?.phase,'invalidating');assert.equal(restart.snapshot().canRestore,false);
failClear=false;const beforeInvalidate=calls;await restart.deactivate();assert.equal(calls,beforeInvalidate);assert.equal(nativeLease,'');assert.equal(await store.read(),null);
await restart.activate(key);failRead=true;await restart.check();assert.equal(restart.snapshot().phase,'unavailable');assert.ok(!restart.snapshot().detail.includes(token));failRead=false;
entries=new Map();await restart.check();assert.equal(restart.snapshot().phase,'recovery');assert.equal(restart.snapshot().canActivate,true);
await restart.activate(key);await restart.deactivate();assert.equal(restart.snapshot().phase,'inactive');
// Two simultaneous calls may not allocate two activations.
let finish!:()=>void;
const blocked:LicenseRequests={...requests,activate:async(d,k)=>{calls++;return new Promise<LicenseGrant>(resolve=>{finish=()=>resolve(first);});}};
const concurrent=new LicenseController(store,native,blocked);await concurrent.check();const before=calls;
const pending=concurrent.activate(key);await new Promise(r=>setTimeout(r,0));await concurrent.activate(key);
assert.equal(calls,before+1);finish();await pending;
assert.equal(concurrent.snapshot().phase,'verified');
console.log('PASS injected native-helper controller: no login on mount, no raw key storage, failed install recovery, offline signed-cache, revocation, restart and idempotent release');
