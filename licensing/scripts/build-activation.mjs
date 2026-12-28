import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, renameSync, statSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve, join, relative, sep, isAbsolute } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const hash=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
const isFile=path=>{try{return !!path&&statSync(path).isFile();}catch{return false;}};
const run=(cmd,args,opts={})=>spawnSync(cmd,args,{cwd:root,encoding:'utf8',shell:false,
  timeout:120000,maxBuffer:4*1024*1024,...opts});
function resolveEnv(value){return value?resolve(value):null;}
function parsePin(path){
  if(!isFile(path))throw new Error('Missing public key pin header');
  // Deliberately narrow external build pin file: public key only, no include
  // chain, executable code or accidentally supplied private key material.
  const text=readFileSync(path,'utf8').replace(/^\uFEFF/,'');
  const lines=text.split(/\r?\n/).map(l=>l.trim()).filter(l=>l&&!l.startsWith('//')&&l!=='#pragma once');
  const ids=lines.map(l=>l.match(/^#define\s+STATEMOTION_LICENSE_KID\s+"([A-Za-z0-9_-]{1,32})"$/)).filter(Boolean);
  const keys=lines.map(l=>l.match(/^#define\s+STATEMOTION_LICENSE_PUBLIC_KEY_HEX\s+"([a-f0-9]{64})"$/)).filter(Boolean);
  if(lines.length!==2||ids.length!==1||keys.length!==1)throw new Error('Pin header must define only release key ID and lowercase 32-byte public key hex');
  return {kid:ids[0][1],publicKey:keys[0][1]};
}
function validApiBase(base) {
  return typeof base==='string' && /^https:\/\/[A-Za-z0-9.-]{1,253}$/.test(base) &&
    !base.slice(8).startsWith('.') && !base.endsWith('.') && !base.includes('..') && base.slice(8).includes('.');
}
function git(args, runner=run){
  const result=runner('git',args);
  if(result.status!==0)throw new Error('Unable to establish Git build provenance');
  return result.stdout.trim();
}
export function parsePeImports(out) {
  const imports=[...new Set(String(out).split(/\r?\n/).map(line=>line.trim().match(/^([a-zA-Z0-9_.-]+\.dll)$/i)?.[1].toLowerCase()).filter(Boolean))].sort();
  if(!imports.length)throw new Error('Could not verify PE imports');
  return imports;
}
const systemImports = new Set(['kernel32.dll','kernelbase.dll','ntdll.dll','crypt32.dll','cryptbase.dll','winhttp.dll','user32.dll',
  'advapi32.dll','ole32.dll','shell32.dll','ws2_32.dll','bcrypt.dll','bcryptprimitives.dll','gdi32.dll','secur32.dll',
  'iphlpapi.dll','normaliz.dll','ncrypt.dll','msvcrt.dll','shlwapi.dll','ucrtbase.dll','rpcrt4.dll','version.dll','psapi.dll']);
export function knownWindowsDll(name) {
  return systemImports.has(name) || /^(?:api|ext)-ms-win-[a-z0-9-]+\.dll$/.test(name) ||
    /^(?:vcruntime140(?:_1)?|msvcp140(?:_[a-z0-9_]+)?|concrt140)\.dll$/.test(name);
}
export function preflight({env=process.env,platform=process.platform,runner=run}={}) {
  const errors=[];
  const pinDir=resolveEnv(env.STATEMOTION_LICENSE_PIN_DIR);
  const pinPath=pinDir?join(pinDir,'statemotion_release_pins.hpp'):null;
  const opensslRoot=resolveEnv(env.STATEMOTION_OPENSSL_ROOT);
  const cryptoLib=resolveEnv(env.STATEMOTION_OPENSSL_CRYPTO_LIB);
  const include=opensslRoot?join(opensslRoot,'include'):null;
  const apiBase=env.STATEMOTION_LICENSE_API_BASE;
  if(platform!=='win32')errors.push('Windows x64 MSVC host required');
  if(platform==='win32'&&env.VSCMD_ARG_TGT_ARCH?.toLowerCase()!=='x64')errors.push('Run from x64 Native Tools Command Prompt for Visual Studio');
  if(!pinPath||!isFile(pinPath))errors.push('Provide STATEMOTION_LICENSE_PIN_DIR containing statemotion_release_pins.hpp');
  else {
    try{
      const rel=relative(realpathSync(root),realpathSync(pinPath));
      if(rel!=='..'&&!rel.startsWith('..'+sep)&&!isAbsolute(rel)) errors.push('Place release pin header outside repository');
      parsePin(pinPath);
    }catch(e){errors.push(e.message);}
  }
  if(!include||!isFile(join(include,'openssl','evp.h'))||!isFile(join(include,'openssl','opensslv.h')))errors.push('Provide OpenSSL 3 development root via STATEMOTION_OPENSSL_ROOT');
  else if(!/^\s*#\s*define\s+OPENSSL_VERSION_MAJOR\s+3\b/m.test(readFileSync(join(include,'openssl','opensslv.h'),'utf8'))) errors.push('OpenSSL 3 required for Ed25519 verification');
  if(!cryptoLib||!isFile(cryptoLib)||!cryptoLib.toLowerCase().endsWith('.lib'))errors.push('Provide matching x64 libcrypto .lib via STATEMOTION_OPENSSL_CRYPTO_LIB');
  if(!validApiBase(apiBase))errors.push('Provide dedicated HTTPS origin in STATEMOTION_LICENSE_API_BASE (no path/port/query/credentials)');
  if(platform==='win32'){
    if(runner('where.exe',['cl.exe']).status!==0)errors.push('cl.exe unavailable');
    if(runner('where.exe',['dumpbin.exe']).status!==0)errors.push('dumpbin.exe unavailable');
  }
  return {ready:!errors.length,errors,licenseProfile:'commercial',pinPath,include,cryptoLib,apiBase};
}
function saveAtomic(source,target) {
  // Build into private temp then replace developer outputs only after checks.
  const bytes=readFileSync(source);
  const tmp=target+'.new';
  writeFileSync(tmp,bytes,{flag:'wx'});
  try{renameSync(tmp,target);}catch(e){rmSync(tmp,{force:true});throw e;}
}
export function build(options={}) {
  const pre=preflight(options);
  if(!pre.ready)throw new Error(pre.errors.join('\n'));
  const sourceCommit=git(['rev-parse','HEAD']);
  const sourceDirty=!!git(['status','--porcelain','--untracked-files=normal']);
  if(sourceDirty)throw new Error('Commit all source changes before commercial activation utility build');
  const temp=mkdtempSync(join(tmpdir(),'sm-activation-'));
  try{
    const pinBytes=readFileSync(pre.pinPath), publicKeyPinSha256=createHash('sha256').update(pinBytes).digest('hex');
    const cryptoLibSha256=hash(pre.cryptoLib);
    writeFileSync(join(temp,'statemotion_release_pins.hpp'),pinBytes);
    parsePin(join(temp,'statemotion_release_pins.hpp'));
    writeFileSync(join(temp,'statemotion_license_api.hpp'),'#pragma once\n#define STATEMOTION_LICENSE_API_BASE "'+pre.apiBase+'"\n');
    const exe=join(temp,'statemotion-license.exe'),obj=join(temp,'license_tool.obj');
    const src=join(root,'licensing','native','license_tool.cpp');
    const cc=run('cl.exe',['/nologo','/std:c++17','/EHsc','/O2','/W4','/WX','/MD',
      '/DSTATEMOTION_COMMERCIAL_LICENSE','/DWIN32_LEAN_AND_MEAN','/DUNICODE','/D_UNICODE',
      '/I'+temp,'/I'+pre.include,'/Fo'+obj,'/Fe'+exe,
      src,pre.cryptoLib,'/link','/INCREMENTAL:NO','/SUBSYSTEM:CONSOLE','/MACHINE:X64',
      'Crypt32.lib','Shell32.lib','Ole32.lib','Uuid.lib','Winhttp.lib','Ws2_32.lib','Advapi32.lib','User32.lib','Bcrypt.lib']);
    if(cc.error||cc.status!==0||!isFile(exe))throw new Error('MSVC activation utility compile/link failed:\n'+cc.stdout+'\n'+cc.stderr);
    const headers=run('dumpbin.exe',['/headers',exe]);
    if(headers.status!==0||!/(?:8664\s+machine|machine\s+\(x64\))/i.test(headers.stdout)||
      !/PE32\+/i.test(headers.stdout))throw new Error('Unable to verify x64 PE32+ activation executable');
    const dep=run('dumpbin.exe',['/imports',exe]);
    if(dep.status!==0)throw new Error('Unable to inspect PE imports');
    const peImports=parsePeImports(dep.stdout);
    const externalCryptoDlls=peImports.filter(d=>/(?:libcrypto|libssl|ssleay|libeay|openssl)/i.test(d));
    const unknown=peImports.filter(d=>!knownWindowsDll(d));
    if(externalCryptoDlls.length||unknown.length)throw new Error('Unresolved non-system DLL dependency: '+unknown.join(', '));
    if(git(['rev-parse','HEAD'])!==sourceCommit||git(['status','--porcelain','--untracked-files=normal']))throw new Error('Source changed during commercial utility build');
    if(hash(pre.pinPath)!==publicKeyPinSha256||hash(pre.cryptoLib)!==cryptoLibSha256)throw new Error('Public key pin or OpenSSL library changed during build');
    const out=join(root,'dist');mkdirSync(out,{recursive:true});
    const published=join(out,'statemotion-license.exe');
    saveAtomic(exe,published);
    const receipt={schema:1,licenseProfile:'commercial',executablePath:'dist/statemotion-license.exe',sha256:hash(published),
      publicKeyPinSha256,cryptoLibSha256,sourceCommit,sourceDirty,
      peImports,externalCryptoDlls,hostCertified:false,apiBase:pre.apiBase};
    writeFileSync(join(out,'statemotion-license.build.json'),JSON.stringify(receipt,null,2)+'\n');
    return {ready:true,...receipt};
  }finally{rmSync(temp,{recursive:true,force:true});}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    if(process.argv.slice(2).some(a=>a!=='--check'))throw new Error('Usage: node licensing/scripts/build-activation.mjs [--check]');
    const result=process.argv.includes('--check')?preflight():build();
    console.log(JSON.stringify(result,null,2));
    if(!result.ready)process.exitCode=1;
  }catch(e){console.error(e.message);process.exitCode=1;}
}
