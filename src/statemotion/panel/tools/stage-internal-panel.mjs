// Produce a development folder, not an installer, not a commercial CCX.
// Install only with Adobe's documented owner-operated UDT workflow.
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync,renameSync,existsSync,realpathSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildPanel,INTERNAL_MARKER} from './build-panel.mjs';
const root=path.resolve(import.meta.dirname,'../../../..');
const panel=path.join(root,'src/statemotion/panel');
export const LAB_ID='io.github.anmol2k5.statemotion.internalqa2602';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
function git(args){
 const r=spawnSync('git',args,{cwd:root,encoding:'utf8',shell:false,timeout:15000});
 if(r.error||r.status!==0)throw Error('Could not identify local source checkpoint');
 return r.stdout.trim();
}
function checkpoint(){
 if(git(['status','--porcelain','--untracked-files=normal']))throw Error('Stage internal profile from clean locally committed source');
 const commit=git(['rev-parse','HEAD']);if(!/^[0-9a-f]{40}$/.test(commit))throw Error('Invalid source revision');
 return commit;
}
export function internalManifest(base){
 if(base?.manifestVersion!==5||base.id!=='io.github.anmol2k5.statemotion.panel'||
    base.host?.app!=='premierepro'||base.host?.minVersion!=='26.3.0'||
    base.main!=='index.html'||base.entrypoints?.length!==1||base.entrypoints[0].type!=='panel'||
    base.addon||Object.keys(base.requiredPermissions??{}).some(k=>!['localFileSystem','clipboard'].includes(k)))
  throw Error('Unexpected production manifest; do not loosen or repurpose the commercial profile');
 return {...base,id:LAB_ID,name:'StateMotion Internal 26.0.2 QA',
  host:{app:'premierepro',minVersion:'26.0.2'},
  requiredPermissions:{localFileSystem:'request',clipboard:'readAndWrite'},
  entrypoints:[{...base.entrypoints[0],id:'statemotion.internalqa2602.panel',label:'StateMotion Internal 26.0.2 QA'}]};
}
export async function stageInternalPanel(name){
 const commit=checkpoint();
 const label=name??'statemotion-internal-2602-'+commit.slice(0,12);
 if(!/^statemotion-internal-2602-[a-zA-Z0-9_-]{1,80}$/.test(label))throw Error('Use a unique internal stage name statemotion-internal-2602-<label>');
 const buildRoot=path.join(root,'build');mkdirSync(buildRoot,{recursive:true});
 if(realpathSync(buildRoot)!==path.join(realpathSync(root),'build'))throw Error('Refusing redirected build folder');
 const output=path.join(buildRoot,label);if(existsSync(output))throw Error('Refusing to overwrite a previous QA stage');
 const temp=mkdtempSync(path.join(buildRoot,'stage-internal-2602-'));
 let published=false;
 try{
  const sourceManifest=readFileSync(path.join(panel,'manifest.json'));
  const manifest=internalManifest(JSON.parse(sourceManifest));
  const stage=path.join(temp,'panel'),dist=path.join(stage,'dist');
  const bundle=await buildPanel({outDir:dist,profile:'internal-2602'});
  const js=readFileSync(path.join(dist,'main.js'));
  if(!js.toString('utf8').includes(INTERNAL_MARKER))throw Error('Missing embedded internal build marker');
  // Profile receipt belongs outside the UDT plugin root.
  renameSync(path.join(dist,'bundle-profile.json'),path.join(temp,'bundle-profile.json'));
  const html=readFileSync(path.join(panel,'index.html'),'utf8');
  if(!/href="\.\/dist\/main\.css"/.test(html)||!/src="\.\/dist\/main\.js"/.test(html))throw Error('Invalid standard panel entry assets');
  writeFileSync(path.join(stage,'index.html'),html.replace('<title>StateMotion</title>','<title>StateMotion Internal 26.0.2 QA</title>'),{flag:'wx'});
  writeFileSync(path.join(stage,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
  const paths=['manifest.json','index.html','dist/main.js','dist/main.css'];
  const files=Object.fromEntries(paths.map(name=>{const b=readFileSync(path.join(stage,name));return [name,{bytes:b.length,sha256:hash(b)}]}));
  const receipt={schema:1,kind:'statemotion-internal-2602-js-development',sourceCommit:commit,sourceDirty:false,
   standardManifestSha256:hash(sourceManifest),productionMinimum:'26.3.0',qaTarget:'26.0.2',panelId:LAB_ID,
   profile:bundle.profile,hostCertified:false,commercial:false,udtPackaged:false,licensingAddon:false,
   files};
  writeFileSync(path.join(temp,'receipt.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});
  writeFileSync(path.join(temp,'README.txt'),'INTERNAL QA ONLY — not an installer, CCX or supported release.\nUse the official UXP Developer Tool with panel/manifest.json on an authorized disposable Premiere 26.0.2 project.\nThe lab has a distinct ID and data folder, no licensing addon or network permission. The same full UI exercises documented APIs when present.\nDo not install native effects, write project changes, enable developer mode or replace existing plugins without owner approval.\nHost compatibility, actual playback/export and installation are not certified by this stage.\nUnload the lab after testing. Keep the production manifest and 26.3+ minimum unchanged.\n',{flag:'wx'});
  if(checkpoint()!==commit||hash(readFileSync(path.join(panel,'manifest.json')))!==receipt.standardManifestSha256)
   throw Error('Source changed while staging');
  renameSync(temp,output);published=true;
  return {...receipt,outputDirectory:output,manifestPath:path.join(output,'panel/manifest.json')};
 }finally{if(!published)rmSync(temp,{recursive:true,force:true});}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{if(process.argv.length>3)throw Error('Usage: node src/statemotion/panel/tools/stage-internal-panel.mjs [statemotion-internal-2602-<label>]');console.log(JSON.stringify(await stageInternalPanel(process.argv[2]),null,2));}
 catch(e){console.error(e.message);process.exitCode=1;}
}
