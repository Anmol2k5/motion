// Requires owner-installed official Adobe Hybrid SDK plus the same trusted
// public pins, service origin and static x64 libcrypto as the commercial AEX.
// Generates only an isolated Windows development candidate; no SDK download,
// signing, installation, UDT invocation or external deployment.
import { spawnSync } from 'node:child_process';
import { existsSync, statSync, readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, renameSync } from 'node:fs';
import { dirname,join,resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { preflight as activationPreflight, parsePeImports, knownWindowsDll } from './build-activation.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const name='statemotion-license.uxpaddon';
const file=p=>{try{return typeof p==='string'&&statSync(p).isFile();}catch{return false;}};
const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
function cmd(binary,args,timeout=120000){
  const child=spawnSync(binary,args,{cwd:root,encoding:'utf8',shell:false,timeout,maxBuffer:8*1024*1024});
  if(child.error||child.status!==0)throw new Error(binary+' failed: '+(child.stdout??'')+'\n'+(child.stderr??''));
  return child.stdout;
}
function source(){
  if(cmd('git',['status','--porcelain','--untracked-files=normal']).trim())
    throw new Error('Commit source changes before building the licensing addon');
  return cmd('git',['rev-parse','HEAD']).trim();
}
export function hybridPreflight({env=process.env,platform=process.platform,runner}={}){
  const pre=activationPreflight({env,platform,...(runner?{runner}:{})});
  const sdkRoot=env.STATEMOTION_UXP_HYBRID_SDK?resolve(env.STATEMOTION_UXP_HYBRID_SDK):null;
  const includes=sdkRoot?[join(sdkRoot,'src','api'),join(sdkRoot,'src','utilities')]:[];
  const sdkHeaders=['UxpAddon.h','UxpAddonShared.h','UxpAddonTypes.h'].map(header=>
    includes.map(dir=>join(dir,header)).find(file));
  const errors=[...pre.errors];
  if(sdkHeaders.some(p=>!p)) errors.push('Provide official Adobe UXP Hybrid Plugin SDK root via STATEMOTION_UXP_HYBRID_SDK (src/api and src/utilities headers)');
  return {...pre,ready:errors.length===0,errors,sdkRoot,includes,sdkHeaders};
}
export function buildAddon(){
  const pre=hybridPreflight();
  if(!pre.ready)throw new Error(pre.errors.join('\n'));
  const sha=source();
  const out=join(root,'dist','uxp-license-addon-'+sha.slice(0,12));
  if(existsSync(out))throw new Error('Existing addon evidence directory; do not overwrite it');
  mkdirSync(dirname(out),{recursive:true});
  // Stage on same filesystem; rename publishes local evidence atomically.
  const temp=mkdtempSync(join(dirname(out),'sm-uxp-addon-'));
  let published=false;
  try{
    const pinHash=hash(pre.pinPath),cryptoHash=hash(pre.cryptoLib);
    const headers=Object.fromEntries(pre.sdkHeaders.map(p=>[p.split(/[\\/]/).pop(),hash(p)]));
    writeFileSync(join(temp,'statemotion_release_pins.hpp'),readFileSync(pre.pinPath));
    writeFileSync(join(temp,'statemotion_license_api.hpp'),'#pragma once\n#define STATEMOTION_LICENSE_API_BASE "'+pre.apiBase+'"\n');
    const obj=join(temp,'uxp-addon.obj'),dll=join(temp,'statemotion-license.dll');
    cmd('cl.exe',['/nologo','/std:c++17','/EHsc','/O2','/W4','/WX','/MD','/LD',
      '/DSTATEMOTION_COMMERCIAL_LICENSE','/DWIN32_LEAN_AND_MEAN','/DUNICODE','/D_UNICODE',
      '/I'+temp,'/I'+pre.include,...pre.includes.map(dir=>'/I'+dir),
      '/Fo'+obj,'/Fe'+dll,join(root,'licensing','native','uxp_addon.cpp'),pre.cryptoLib,
      '/link','/INCREMENTAL:NO','/MACHINE:X64','/IMPLIB:'+join(temp,'uxp-addon.lib'),
      'Crypt32.lib','Shell32.lib','Ole32.lib','Uuid.lib','Winhttp.lib','Ws2_32.lib','Advapi32.lib','User32.lib','Bcrypt.lib']);
    const pe=cmd('dumpbin.exe',['/headers',dll]),exports=cmd('dumpbin.exe',['/exports',dll]);
    if(!/(?:8664\s+machine|machine\s+\(x64\))/i.test(pe)||!/PE32\+/i.test(pe)||!/DLL/i.test(pe))throw new Error('Addon is not x64 PE32+ DLL');
    if(!/uxp.{0,30}addon|addon.{0,30}init/i.test(exports))throw new Error('Unable to identify SDK addon exports; inspect official SDK version');
    const imports=parsePeImports(cmd('dumpbin.exe',['/imports',dll]));
    if(imports.some(d=>!knownWindowsDll(d)))throw new Error('Unexpected non-system addon dependency');
    if(source()!==sha||hash(pre.pinPath)!==pinHash||hash(pre.cryptoLib)!==cryptoHash||
       pre.sdkHeaders.some(p=>hash(p)!==headers[p.split(/[\\/]/).pop()]))throw new Error('Addon inputs changed during build');
    // Keep only the DLL payload and receipt, never generated pin headers,
    // intermediate files, import libraries or SDK sources in the artifact.
    const candidate=mkdtempSync(join(dirname(out),'sm-uxp-evidence-'));
    try{
      writeFileSync(join(candidate,name),readFileSync(dll),{flag:'wx'});
      const receipt={schema:1,kind:'stateMotion-uxp-license-addon',licenseProfile:'commercial',sourceCommit:sha,
        sourceDirty:false,target:'windows-x64',name,apiBase:pre.apiBase,publicKeyPinSha256:pinHash,cryptoLibSha256:cryptoHash,
        sdkHeaderSha256:headers,imports,sha256:hash(join(candidate,name)),hostCertified:false,udtPackaged:false};
      writeFileSync(join(candidate,'receipt.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});
      renameSync(candidate,out);published=true;
      return {out,...receipt};
    }finally{if(!published)rmSync(candidate,{recursive:true,force:true});}
  }finally{rmSync(temp,{recursive:true,force:true});}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    if(process.argv.slice(2).some(a=>a!=='--check'))throw new Error('Usage: node licensing/scripts/build-uxp-addon.mjs [--check]');
    const result=process.argv.includes('--check')?hybridPreflight():{ready:true,...buildAddon()};
    console.log(JSON.stringify(result,null,2));
    if(!result.ready)process.exitCode=1;
  }catch(e){console.error(e.message);process.exitCode=1;}
}
