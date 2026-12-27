import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {mkdtempSync,mkdirSync,chmodSync,readFileSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {randomBytes,generateKeyPairSync} from 'node:crypto';
import {openDatabase} from '../db.mjs';
import {createStore} from '../store.mjs';
import {createBackup,restoreBackup} from '../scripts/backup-db.mjs';
test('online SQLite backup captures WAL, verifies integrity and restores active credentials with original secret custody',{skip:process.platform==='win32'},async()=>{
 const originalUmask=process.umask(0o077);
 const dir=mkdtempSync(join(tmpdir(),'sm-recovery-'));
 const cfg={signing:{privateKey:generateKeyPairSync('ed25519').privateKey,kid:'restore-fixture'},keySeed:randomBytes(32)};
 const src=join(dir,'live');mkdirSync(src,{mode:0o700});const source=join(src,'licenses.db');
 let db=openDatabase(source),restoredDb;
 try{
   const store=createStore({db,...cfg});const issued=store.adminIssue({deviceLimit:1});
   const active=store.activate({licenseKey:issued.licenseKey,deviceId:'a'.repeat(64)});
   assert.ok(existsSync(source+'-wal'),'Test exercises an online WAL database');
   const backupDir=join(dir,'backup');
   const result=await createBackup(source,backupDir);
   assert.equal(result.requiresOriginalSigningAndDerivationSecrets,true);
   await assert.rejects(()=>createBackup(source,backupDir));
   const bytes=readFileSync(join(backupDir,'licenses.db'));
   for(const credential of [issued.licenseKey,active.activationToken,cfg.keySeed.toString('hex')])assert.ok(!bytes.includes(Buffer.from(credential)));
   assert.ok(!bytes.includes(cfg.keySeed));
   const restoreDir=join(dir,'restored');
   await restoreBackup(backupDir,restoreDir);
   restoredDb=openDatabase(join(restoreDir,'licenses.db'));
   const restored=createStore({db:restoredDb,...cfg});
   assert.equal(restored.renew({activationToken:active.activationToken,deviceId:'a'.repeat(64)}).activationToken,active.activationToken);
   await assert.rejects(()=>restoreBackup(backupDir,restoreDir));
   // Snapshot has no server signing material and is not automatically applied.
   assert.equal(store.adminInspect({licenseId:issued.licenseId}).activations.length,1);
   chmodSync(join(backupDir,'licenses.db'),0o644);
   await assert.rejects(()=>restoreBackup(backupDir,join(dir,'insecure-copy')));
   chmodSync(join(backupDir,'licenses.db'),0o600);
   writeFileSync(join(backupDir,'licenses.db'),Buffer.concat([bytes,Buffer.from('tamper')]));
   await assert.rejects(()=>restoreBackup(backupDir,join(dir,'tampered')));
   assert.ok(!existsSync(join(dir,'tampered')));
 }finally{restoredDb?.close();db.close();rmSync(dir,{recursive:true,force:true});process.umask(originalUmask);}
});
