import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { hybridManifest } from '../scripts/stage-hybrid-panel.mjs';
import { hybridPreflight } from '../scripts/build-uxp-addon.mjs';
const base=JSON.parse(readFileSync(new URL('../../src/statemotion/panel/manifest.json',import.meta.url),'utf8'));
test('hybrid packaging preserves panel identity, minimum host and exact scoped network permission',()=>{
  const manifest=hybridManifest(base,'https://license.example.com');
  assert.equal(manifest.manifestVersion,6);
  assert.equal(manifest.id,base.id);assert.deepEqual(manifest.host,base.host);
  assert.deepEqual(manifest.requiredPermissions.network,{domains:['https://license.example.com']});
  assert.equal(manifest.requiredPermissions.enableAddon,true);
  assert.equal(manifest.addon.name,'statemotion-license.uxpaddon');
  assert.equal(base.manifestVersion,5);
  assert.equal(base.requiredPermissions.network,undefined);
  for(const origin of ['http://license.example.com','https://example.com/api','https://evil.com@safe.com','https://example.com:443','https://*.example.com','https://..example.com','https://example.com?x'])
    assert.throws(()=>hybridManifest(base,origin));
  assert.throws(()=>hybridManifest({...base,host:{app:'premierepro',minVersion:'26.0.2'}},'https://license.example.com'));
});
test('hybrid build gate refuses absent official SDK, crypto pins and Windows host',()=>{
  const pre=hybridPreflight({env:{},platform:'linux'});
  assert.equal(pre.ready,false);
  for(const expected of ['Windows x64','STATEMOTION_UXP_HYBRID_SDK','STATEMOTION_OPENSSL_ROOT','STATEMOTION_LICENSE_PIN_DIR'])assert.ok(pre.errors.some(e=>e.includes(expected)));
});
