// Prepare a real Windows-only Hybrid panel candidate for Adobe UDT packaging.
// The actual CCX install and host acceptance are separate, mandatory gates.
// Never fabricate or rename a ZIP into a CCX; retain the v5 development panel.
import { spawnSync } from 'node:child_process';
import { readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync,renameSync,existsSync,statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname,join,resolve,isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hybridPreflight } from './build-uxp-addon.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const panel=join(root,'src','statemotion','panel');
const addon='statemotion-license.uxpaddon';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const shaFile=p=>hash(readFileSync(p));
const safeRelative=name=>typeof name==='string'&&name.length>0&&!isAbsolute(name)&&!name.includes('..')&&!/[\\:\x00-\x1f]/.test(name);
function run(cmd,args){
  const child=spawnSync(cmd,args,{cwd:root,encoding:'utf8',shell:false,timeout:180000,maxBuffer:8*1024*1024});
  if(child.error||child.status!==0)throw new Error(cmd+' failed: '+(child.stdout??'')+'\n'+(child.stderr??''));
  return child.stdout;
}
function source(){
  if(run('git',['status','--porcelain','--untracked-files=normal']).trim())throw new Error('Build Hybrid panel from a clean source commit');
  return run('git',['rev-parse','HEAD']).trim();
}
export function hybridManifest(base,origin){
  if(!base||base.manifestVersion!==5||base.id!=='io.github.anmol2k5.statemotion.panel'||base.host?.app!=='premierepro')
    throw new Error('Unexpected base panel manifest');
  const m=String(base.host.minVersion??'').match(/^(\d+)\.(\d+)\.(\d+)$/);
  if(!m||(Number(m[1])<26)||(Number(m[1])===26&&Number(m[2])<2))
    throw new Error('Hybrid panel must require Premiere 26.2 or later; preserve any stricter source API minimum');
  if(typeof origin!=='string'||!/^https:\/\/[A-Za-z0-9.-]{1,253}$/.test(origin)||origin.includes('..')||
     !origin.slice(8).includes('.')||origin.slice(8).startsWith('.')||origin.endsWith('.'))throw new Error('Invalid dedicated licensing origin');
  if(base.requiredPermissions?.network||base.requiredPermissions?.enableAddon||base.addon)
    throw new Error('Unexpected existing addon/network permissions');
  return {...base,manifestVersion:6,addon:{name:addon},
    requiredPermissions:{...base.requiredPermissions,enableAddon:true,network:{domains:[origin]}}};
}
export function stage(addonDirectory,outputDirectory,{signedAddonPath,publisherThumbprint}={}){
  if(Boolean(signedAddonPath)!==Boolean(publisherThumbprint))throw new Error("Supply both a signed addon copy and externally trusted publisher thumbprint, or neither for host validation");
  const pre=hybridPreflight();
  if(!pre.ready)throw new Error(pre.errors.join('\n'));
  const commit=source();
  addonDirectory=resolve(addonDirectory);outputDirectory=resolve(outputDirectory);
  if(existsSync(outputDirectory))throw new Error('Refusing to overwrite staging directory');
  const receipt=JSON.parse(readFileSync(join(addonDirectory,'receipt.json'),'utf8'));
  const originalAddonPath=join(addonDirectory,addon);
  const original=readFileSync(originalAddonPath);
  let image=original;
  if(receipt.schema!==1||receipt.kind!=='stateMotion-uxp-license-addon'||receipt.licenseProfile!=='commercial'||
     receipt.target!=='windows-x64'||receipt.name!==addon||receipt.sourceCommit!==commit||receipt.sourceDirty!==false||
     receipt.sha256!==hash(original)||receipt.apiBase!==pre.apiBase||receipt.publicKeyPinSha256!==shaFile(pre.pinPath)||
     receipt.cryptoLibSha256!==shaFile(pre.cryptoLib)||receipt.hostCertified!==false||
     original.length<128||original.subarray(0,2).toString()!=='MZ')throw new Error('Addon evidence does not match source, pins, origin or binary');
  let signature=null;
  if(signedAddonPath){
    if(!/^[0-9A-F]{40}$/.test(publisherThumbprint))throw new Error('Use an externally trusted uppercase publisher certificate thumbprint');
    signedAddonPath=resolve(signedAddonPath);
    signature=JSON.parse(run('python',['-B',join(root,'licensing','scripts','verify-addon-signature.py'),originalAddonPath,signedAddonPath,publisherThumbprint]));
    image=readFileSync(signedAddonPath);
    if(signature.authenticode!=='Valid'||signature.originalSha256!==hash(original)||
       signature.signedSha256!==hash(image)||signature.publisherThumbprint!==publisherThumbprint)
      throw new Error('Signed addon evidence mismatch');
  }
  // Fresh lockfile build. No user-selected JS, no cached panel from a different
  // branch, and no implicit network origin expansion.
  const npm=process.platform==='win32'?'npm.cmd':'npm';
  // Windows .cmd files require the shell. Call node's installed npm-cli.js
  // rather than shell interpolation of paths or arguments.
  if(process.platform==='win32'){
    const npmCli=join(dirname(process.execPath),'node_modules','npm','bin','npm-cli.js');
    if(!existsSync(npmCli))throw new Error('Node installation with npm-cli.js required for the isolated panel build');
    run(process.execPath,[npmCli,'--prefix','src/statemotion/panel','ci','--no-audit','--no-fund']);
    run(process.execPath,[npmCli,'--prefix','src/statemotion/panel','run','build']);
  }else{
    run(npm,['--prefix','src/statemotion/panel','ci','--no-audit','--no-fund']);
    run(npm,['--prefix','src/statemotion/panel','run','build']);
  }
  if(source()!==commit)throw new Error('Source changed during panel build');
  const base=JSON.parse(readFileSync(join(panel,'manifest.json'),'utf8'));
  const manifest=hybridManifest(base,pre.apiBase);
  const html=readFileSync(join(panel,base.main),'utf8');
  const paths=new Set([base.main,'dist/main.js','dist/main.css',...(base.icons??[]).map(x=>x.path)]);
  for(const match of html.matchAll(/(?:src|href)="([^"]+)"/g))paths.add(match[1].replace(/^\.\//,''));
  const entries=new Map([['manifest.json',Buffer.from(JSON.stringify(manifest,null,2)+'\n')],['addons/win/x64/'+addon,image]]);
  for(const path of paths){
    if(!safeRelative(path)||!statSync(join(panel,path)).isFile())throw new Error('Unsafe or missing panel asset');
    const bytes=readFileSync(join(panel,path));
    if(!bytes.length)throw new Error('Empty panel asset');
    entries.set(path,bytes);
  }
  mkdirSync(dirname(outputDirectory),{recursive:true});
  const temp=mkdtempSync(join(dirname(outputDirectory),'hybrid-panel-'));
  let published=false;
  try{
    for(const [path,data] of entries){const file=join(temp,path);mkdirSync(dirname(file),{recursive:true});writeFileSync(file,data,{flag:'wx'});}
    if(source()!==commit)throw new Error('Source changed during staging');
    renameSync(temp,outputDirectory);published=true;
    const evidence={schema:1,kind:'hybrid-panel-staging',sourceCommit:commit,target:'windows-x64',
      addonReceiptSha256:shaFile(join(addonDirectory,'receipt.json')),addonOriginalSha256:hash(original),
      addonSha256:hash(image),addonSigned:signature!==null,publisherThumbprint:signature?.publisherThumbprint??null,
      hostCertified:false,udtPackaged:false,
      files:Object.fromEntries([...entries].map(([name,bytes])=>[name,{bytes:bytes.length,sha256:hash(bytes)}]))};
    return {outputDirectory,...evidence};
  }finally{if(!published)rmSync(temp,{recursive:true,force:true});}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    if(![4,6].includes(process.argv.length))throw new Error('Usage: node licensing/scripts/stage-hybrid-panel.mjs <addon evidence directory> <new staging folder> [<signed addon copy> <trusted publisher thumbprint>]');
    console.log(JSON.stringify(stage(process.argv[2],process.argv[3],{signedAddonPath:process.argv[4],publisherThumbprint:process.argv[5]}),null,2));
  }catch(e){console.error(e.message);process.exitCode=1;}
}
