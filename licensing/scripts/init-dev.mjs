import { randomBytes, generateKeyPairSync } from 'node:crypto';
import { chmodSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, relative, sep, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const target=process.argv[2];
if(process.argv.length!==3||!target){console.error('Usage: node licensing/scripts/init-dev.mjs /absolute/private/new-directory');process.exit(2);}
const dir=resolve(target);
const rel=relative(root,dir);
if(!isAbsolute(target)||(rel!=='..'&&!rel.startsWith('..'+sep)&&!isAbsolute(rel))){
  console.error('Choose an absolute new private directory outside the source repository.');process.exit(2);
}
process.umask(0o077);
try{
  mkdirSync(dir,{mode:0o700});
  if(process.platform!=='win32'&&(statSync(dir).mode&0o077)!==0)throw new Error('The directory must be owner-only');
  const file=(name,value)=>{const p=join(dir,name);writeFileSync(p,value,{mode:0o600,flag:'wx'});return p;};
  const p=generateKeyPairSync('ed25519');
  const pub=Buffer.from(p.publicKey.export({format:'jwk'}).x,'base64url').toString('hex');
  const signing=file('dev-signing-key.pem',p.privateKey.export({type:'pkcs8',format:'pem'}));
  const seed=file('dev-key-seed.hex',randomBytes(32).toString('hex')+'\n');
  const admin=file('dev-admin-token.txt',randomBytes(32).toString('base64url')+'\n');
  file('dev-webhook-secret.txt',randomBytes(24).toString('hex')+'\n');
  file('statemotion_release_pins.hpp','#pragma once\n#define STATEMOTION_LICENSE_KID "dev-local-v1"\n#define STATEMOTION_LICENSE_PUBLIC_KEY_HEX "'+pub+'"\n');
  // Paths only; no secret values enter the environment file or console output.
  const env={NODE_ENV:'development',SM_LICENSE_DB:join(dir,'licenses.db'),SM_LICENSE_HOST:'127.0.0.1',
    SM_LICENSE_PORT:'8280',SM_LICENSE_SIGNING_KID:'dev-local-v1',SM_LICENSE_SIGNING_KEY:signing,
    SM_LICENSE_SEED_FILE:seed,SM_LICENSE_ADMIN_TOKEN_FILE:admin};
  file('server.env',Object.entries(env).map(([k,v])=>k+'='+JSON.stringify(v)).join('\n')+'\n');
  if(process.platform==='win32')console.log('Restrict generated development secrets with NTFS ACLs before use.');
  console.log('Created private DEVELOPMENT-only licensing configuration. Never distribute the development pin or signing material.');
  console.log('Start: node --env-file="'+join(dir,'server.env')+'" licensing/server.mjs');
}catch(e){console.error('Initialization did not complete. Use a new directory; never overwrite existing signing keys.');process.exitCode=1;}
