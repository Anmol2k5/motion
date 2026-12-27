// StateMotion Preset Panel — deterministic bundle build via locked esbuild.
// CLI defaults exclusively to the standard panel. The internal compatibility
// stage calls this build function with a different output dir and profile.
import {build} from 'esbuild';
import * as path from 'node:path';
import * as fs from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const panelDir=path.resolve(import.meta.dirname,'..');
export const INTERNAL_MARKER='STATEMOTION-INTERNAL-2602-QA-ONLY-NOT-FOR-DISTRIBUTION';
export async function buildPanel({outDir=path.join(panelDir,'dist'),profile='standard-263'}={}){
 if(profile!=='standard-263'&&profile!=='internal-2602')throw Error('Unknown StateMotion panel build profile');
 outDir=path.resolve(outDir);
 if(profile==='internal-2602'&&outDir===path.join(panelDir,'dist'))throw Error('Internal build cannot overwrite the standard panel');
 fs.mkdirSync(outDir,{recursive:true});
 await build({
  entryPoints:[path.join(panelDir,'src','main.ts')],bundle:true,outfile:path.join(outDir,'main.js'),
  format:'iife',target:'es2020',loader:{'.css':'css'},
  define:{__STATEMOTION_PANEL_PROFILE__:JSON.stringify(profile)},
  ...(profile==='internal-2602'?{banner:{js:'/* '+INTERNAL_MARKER+' */'}}:{}),
  logLevel:'info',
 });
 const files=Object.fromEntries(['main.js','main.css'].map(name=>{
  const bytes=fs.readFileSync(path.join(outDir,name));return [name,{bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}];
 }));
 const receipt={schema:1,profile,files};
 fs.writeFileSync(path.join(outDir,'bundle-profile.json'),JSON.stringify(receipt,null,2)+'\n');
 return receipt;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.argv.length!==2)throw Error('Build standard panel without profile/output arguments; use stage-internal-panel for the lab');
 await buildPanel();console.log('Built standard Premiere 26.3+ panel');
}
