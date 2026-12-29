// Windows-only native rebuild. Never installs plugins or certifies Premiere behavior.
import {tmpdir} from 'node:os';
import {rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {existsSync,statSync,readFileSync,writeFileSync,mkdirSync,mkdtempSync,realpathSync} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const repo=path.resolve(import.meta.dirname,'..');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const text=result=>(result.stdout??'')+(result.stderr??'')+(result.error?.message??'');
export function componentVersion(header,pipl){
 const define=name=>header.match(new RegExp('^\\s*#define\\s+STATEMOTION_'+name+'_VERSION\\s+(\\w+)','m'))?.[1];
 const values=[define('MAJOR'),define('MINOR'),define('BUG'),define('BUILD')];
 if(values.some(value=>!value||!/^\d+$/.test(value)))throw Error('Native version declarations missing or invalid');
 const [major,minor,patch,build]=values.map(Number);
 const stage=define('STAGE');
 // Official SDK verification: these masks and shifts are specific to the
 // currently supported low-major version encoding; never guess a newer ABI.
 const stages={PF_Stage_DEVELOP:0,PF_Stage_ALPHA:1,PF_Stage_BETA:2,PF_Stage_RELEASE:3};
 if(!(stage in stages)||major>7||minor>15||patch>15||build>511)throw Error('Unsupported native version encoding');
 const expected=(major<<19)|(minor<<15)|(patch<<11)|(stages[stage]<<9)|build;
 const actual=Number(pipl.match(/AE_Effect_Version\s*\{\s*(\d+)/)?.[1]);
 if(actual!==expected)throw Error('Native PiPL and effect version disagree');
 return {version:`${major}.${minor}.${patch}`,stage:stage==='PF_Stage_RELEASE'?'release':stage==='PF_Stage_DEVELOP'?'development':stage==='PF_Stage_ALPHA'?'alpha':'beta',piplVersion:actual};
}

export function preflightNative({platform=process.platform,sdk=process.env.STATEMOTION_SDK,msbuild=process.env.STATEMOTION_MSBUILD||'MSBuild.exe',run=spawnSync,commercial=false,pinDir=process.env.STATEMOTION_LICENSE_PIN_DIR,opensslRoot=process.env.STATEMOTION_OPENSSL_ROOT,cryptoLib=process.env.STATEMOTION_OPENSSL_CRYPTO_LIB,toolset='v142'}={}){
 const blockers=[],tools={};
 if(!['v142','v143'].includes(toolset))blockers.push('Toolset must be v142 (existing default) or v143 (explicit VS 2022 override).');
 if(platform!=='win32')blockers.push('Native build requires Windows x64 with a Visual Studio x64 developer environment.');
 if(!sdk)blockers.push('Set STATEMOTION_SDK to the official Adobe After Effects Effect SDK root.');
 else {
  for(const file of ['Examples/Headers/AE_Effect.h','Examples/Headers/AE_Macros.h','Examples/Resources/PiPLTool.exe']){
   const full=path.join(sdk,file);if(!existsSync(full)||!statSync(full).isFile())blockers.push('Missing SDK file: '+file);
  }
  for(const dir of ['Examples/Headers/SP','Examples/Headers/Win','Examples/Util']){
   const full=path.join(sdk,dir);if(!existsSync(full)||!statSync(full).isDirectory())blockers.push('Missing SDK directory: '+dir);
  }
 }
 if(commercial){
  const checkFile=(file,label)=>{if(!file||!existsSync(file)||!statSync(file).isFile()){blockers.push(label);return false;}return true;};
  const pins=pinDir&&path.join(pinDir,'statemotion_release_pins.hpp');
  if(checkFile(pins,'Set STATEMOTION_LICENSE_PIN_DIR to a directory with the release public pin header.')){
   const lines=readFileSync(pins,'utf8').replace(/^\uFEFF/,'').split(/\r?\n/).map(line=>line.trim()).filter(line=>line&&!line.startsWith('//')&&line!=='#pragma once');
   const kid=lines.filter(line=>/^#define\s+STATEMOTION_LICENSE_KID\s+"[A-Za-z0-9_-]{1,32}"$/.test(line));
   const key=lines.filter(line=>/^#define\s+STATEMOTION_LICENSE_PUBLIC_KEY_HEX\s+"[a-f0-9]{64}"$/.test(line));
   const rel=path.relative(realpathSync(repo),realpathSync(pins));
   if(!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep))blockers.push('Release pin header must be outside the source checkout.');
   if(lines.length!==2||kid.length!==1||key.length!==1)blockers.push('Release pin header must define a valid key ID and Ed25519 public key only.');
  }
  checkFile(opensslRoot&&path.join(opensslRoot,'include/openssl/evp.h'),'Set STATEMOTION_OPENSSL_ROOT to an official OpenSSL 3 installation.');
  checkFile(opensslRoot&&path.join(opensslRoot,'include/openssl/opensslv.h'),'OpenSSL version header missing from development installation.');
  checkFile(cryptoLib,'Set STATEMOTION_OPENSSL_CRYPTO_LIB to the matching Windows x64 libcrypto library.');
 }
 if(platform==='win32'){
  const ms=run(msbuild,['/version','/nologo'],{encoding:'utf8',shell:false,timeout:30000});
  tools[msbuild]=text(ms);
  if(ms.status!==0)blockers.push('Cannot run MSBuild in the Visual Studio developer prompt.');
  // cl /? may fail or paginate in a non-interactive environment, even when
  // compiling works. Check C++17, actual target architecture and SDK headers.
  const dir=mkdtempSync(path.join(tmpdir(),'sm-compiler-'));
  try{
   writeFileSync(path.join(dir,'probe.cpp'),[
    '#include <windows.h>', '#include <filesystem>',
    '#if !defined(_M_X64) || defined(_M_ARM64EC)', '#error Need x64 MSVC', '#endif',
    'static_assert(sizeof(void*)==8);','int main(){return 0;}'
   ].join('\n'));
   const result=run('cl.exe',['/std:c++17','/EHsc','/c','/Foprobe.obj','probe.cpp'],
    {cwd:dir,encoding:'utf8',shell:false,timeout:45000});
   tools['cl.exe']=text(result);
   const object=path.join(dir,'probe.obj');
   if(result.status!==0||!existsSync(object)||statSync(object).size===0)
    blockers.push('MSVC x64 C++17 compile probe failed. Use a VS x64 developer prompt with Windows SDK. '+text(result).slice(-600));
  }finally{rmSync(dir,{recursive:true,force:true});}
 }
 return {ready:blockers.length===0,blockers,tools,hostValidation:'NOT_YET_TESTED',licenseProfile:commercial?'commercial':'development',toolset};
}
export function buildNative({root=repo,sdk=process.env.STATEMOTION_SDK,platform=process.platform,msbuild=process.env.STATEMOTION_MSBUILD||'MSBuild.exe',run=spawnSync,outputRoot=path.join(root,'build/native-validation'),commercial=false,pinDir=process.env.STATEMOTION_LICENSE_PIN_DIR,opensslRoot=process.env.STATEMOTION_OPENSSL_ROOT,cryptoLib=process.env.STATEMOTION_OPENSSL_CRYPTO_LIB,toolset='v142'}={}){
 const readiness=preflightNative({platform,sdk,msbuild,run,commercial,pinDir,opensslRoot,cryptoLib,toolset});
 if(!readiness.ready)throw Error(readiness.blockers.join('\n'));
 mkdirSync(outputRoot,{recursive:true});const runDir=mkdtempSync(path.join(outputRoot,'run-'));
 const evidence={status:'failed',startedAt:new Date().toISOString(),runDir,configuration:'Release',platform:'x64',hostValidation:'NOT_YET_TESTED',licenseProfile:readiness.licenseProfile,toolset:readiness.toolset,tools:readiness.tools};
 const save=()=>writeFileSync(path.join(runDir,'evidence.json'),JSON.stringify(evidence,null,2)+'\n');
 try{
  const git=args=>{
   const result=run('git',args,{cwd:root,encoding:'utf8',shell:false});
   if(result.status!==0)throw Error('Cannot record source provenance: '+text(result));return result.stdout.trim();
  };
  evidence.source={commit:git(['rev-parse','HEAD']),dirty:git(['status','--porcelain']).length>0};
  const contract=JSON.parse(readFileSync(path.join(root,'shared/schema/parameter-contract.json'),'utf8'));
  if(commercial){
   // Provenance binds the binary to the selected public pin file and crypto
   // library, without writing key material into logs or tracked source.
   evidence.licensing={publicKeyPinSha256:digest(readFileSync(path.join(pinDir,'statemotion_release_pins.hpp'))),cryptoLibSha256:digest(readFileSync(cryptoLib))};
  }
  evidence.componentVersion=componentVersion(readFileSync(path.join(root,'src/statemotion/adobe/statemotion_effect.h'),'utf8'),readFileSync(path.join(root,'src/statemotion/adobe/statemotion_effect.r'),'utf8'));
  evidence.contract={schemaVersion:contract.schemaVersion,bindingRevision:contract.bindingRevision,parameterCount:contract.parameters.length};
  evidence.sdk={effectHeaderSha256:digest(readFileSync(path.join(sdk,'Examples/Headers/AE_Effect.h'))),piplToolSha256:digest(readFileSync(path.join(sdk,'Examples/Resources/PiPLTool.exe')))};
  const contractCheck=run(process.execPath,['tools/generate-contract.js','--check'],{cwd:root,encoding:'utf8',shell:false});
  writeFileSync(path.join(runDir,'contract.log'),text(contractCheck));
  if(contractCheck.status!==0)throw Error('Generated contract check failed; see contract.log');
  const output=path.join(runDir,'bin'),intermediate=path.join(runDir,'obj');
  mkdirSync(output);mkdirSync(intermediate);
  const args=[path.join(root,'src/statemotion/adobe/statemotion_effect.sln'),'/t:Rebuild','/p:Configuration=Release','/p:Platform=x64',`/p:PlatformToolset=${toolset}`,`/p:SMCommercialLicense=${commercial?'true':'false'}`,`/p:OutDir=${output}${path.sep}`,`/p:IntDir=${intermediate}${path.sep}`,'/nologo'];
  evidence.command={executable:msbuild,args};save();
  const result=run(msbuild,args,{cwd:root,encoding:'utf8',shell:false,maxBuffer:32*1024*1024,env:{...process.env,STATEMOTION_SDK:sdk,...(commercial?{STATEMOTION_LICENSE_PIN_DIR:pinDir,STATEMOTION_OPENSSL_ROOT:opensslRoot,STATEMOTION_OPENSSL_CRYPTO_LIB:cryptoLib}:{})}});
  writeFileSync(path.join(runDir,'build.log'),text(result));evidence.buildExitCode=result.status;
  if(result.status!==0)throw Error('Native build failed; see build.log');
  const binary=path.join(output,'StateMotion.aex');if(!existsSync(binary))throw Error('Native output missing after rebuild');
  const bytes=readFileSync(binary),pe=bytes.length>=64?bytes.readUInt32LE(60):0;
  if(bytes.length<64||bytes.toString('ascii',0,2)!=='MZ'||pe<64||pe+24>bytes.length||bytes.toString('ascii',pe,pe+4)!=='PE\0\0'||bytes.readUInt16LE(pe+4)!==0x8664||(bytes.readUInt16LE(pe+22)&0x2000)===0)throw Error('Native output must be an AMD64 PE DLL');
  evidence.binary={path:binary,bytes:bytes.length,sha256:digest(bytes)};
  const checklist=readFileSync(path.join(root,'docs/releases/v0.1-alpha-test-checklist.md'),'utf8');
  writeFileSync(path.join(runDir,'host-checklist.md'),`# Desktop validation for this build\n\nSource commit: ${evidence.source.commit}\nSource has uncommitted changes: ${evidence.source.dirty}\nNative SHA-256: ${evidence.binary.sha256}\nBinding revision: ${evidence.contract.bindingRevision}\nLicense profile: ${evidence.licenseProfile}\n\nOperator: NOT RECORDED\nPremiere version: NOT RECORDED\nSDK version: NOT RECORDED (identify your installed SDK; hashes are in evidence.json)\nInstalled native SHA-256: NOT RECORDED\nEvidence attachments: NOT RECORDED\n\nAll host results: NOT YET TESTED. Build success does not close any host gate.\nRecord actual steps/results and attachment paths beside checked items.\n\n${checklist}`);
  evidence.status='built';
  return evidence;
 }catch(error){evidence.error=error.message;throw error;}
 finally{evidence.finishedAt=new Date().toISOString();save();}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  if(process.argv.slice(2).some(arg=>!['--check','--commercial','--toolset=v142','--toolset=v143'].includes(arg))||process.argv.slice(2).filter(arg=>arg.startsWith('--toolset=')).length>1)throw Error('Usage: node tools/build-native.mjs [--check] [--commercial] [--toolset=v142|v143]');
  const commercial=process.argv.includes('--commercial');
  const toolset=process.argv.slice(2).find(arg=>arg.startsWith('--toolset='))?.split('=')[1]||'v142';
  const result=process.argv.includes('--check')?preflightNative({commercial,toolset}):buildNative({commercial,toolset});
  console.log(JSON.stringify(result,null,2));if(result.ready===false)process.exitCode=1;
 }catch(error){console.error(error.message);process.exitCode=1;}
}
