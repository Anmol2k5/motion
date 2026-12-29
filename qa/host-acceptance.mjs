/** Candidate-bound host acceptance evidence. No Adobe/OS automation and no
 * claim of host certification: this checks operator evidence completeness,
 * hashes, candidate identity and the mandatory hardware/check matrix.
 */
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,statSync,realpathSync,createReadStream} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const matrix = Object.freeze({
  'windows-cpu': 'Windows x64, Premiere software-only rendering',
  'windows-nvidia': 'Windows x64, Premiere NVIDIA CUDA rendering',
  'windows-amd': 'Windows x64, Premiere AMD OpenCL rendering',
});
export const checks = Object.freeze({
  install:['Clean install, discovery, duplicate prevention, upgrade and uninstall','log'],
  identity:['Match name, all current disk IDs and expected revision/count; legacy project interpretation','log'],
  world8:['8-bit ARGB, padded strides, alpha; preview and export without AEVideoFilter:11','render'],
  world16:['16-bit supported host path, padded strides and alpha; no exception','render'],
  playback:['Scrubbing, real-time preview, A/B endpoints, easing/timing, transport','render'],
  visualFx:['Stroke, shadow, glow, crop, rounded mask, motion blur and transparent edges','render'],
  persistence:['Multiple instances / tracks, project save/reopen, undo and redo','log'],
  panel:['Actual Premiere UXP load, selection-change safety, presets, writes, clipboard','log'],
  'resolution-1080p':['1920x1080 measured preview/export, frame evidence','benchmark'],
  'resolution-4k':['3840x2160 measured preview/export, frame evidence','benchmark'],
  'resolution-8k':['7680x4320 measured preview/export, frame evidence','benchmark'],
  'ame-export':['Adobe Media Encoder final export compared with Premiere output at same frames','render'],
  stress:['Long-duration playback, concurrent frame/instance render and bounded memory','benchmark'],
  recovery:['Missing/disabled driver and fallback, invalid/missing capability, safe device recovery','log'],
  licensing:['Trial, activation, expiry, revoke, offline grant, watermark CPU/GPU; no network on render','log'],
});
const checkKeys=Object.keys(checks), hardwareKeys=Object.keys(matrix);
const hashPattern=/^[a-f0-9]{64}$/;
const commitPattern=/^[a-f0-9]{40}$/;
function assert(ok,message){if(!ok)throw Error(message);}
function isObject(v){return v!==null && typeof v==='object' && !Array.isArray(v);}
function requiredString(v,label){assert(typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=4000,label+' required');return v;}
function sha(v,label){assert(typeof v==='string'&&hashPattern.test(v),label+' invalid SHA-256');return v;}
function file(filePath){const s=statSync(filePath);assert(s.isFile()&&s.size>0,`Missing or empty file: ${path.basename(filePath)}`);return s;}
async function hashFile(filePath){file(filePath);const h=createHash('sha256');for await(const chunk of createReadStream(filePath))h.update(chunk);return h.digest('hex');}
function sameKeys(o,keys,label){assert(isObject(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k)),`${label} missing, extra or duplicate identifiers`);}
function readJson(p){file(p);assert(statSync(p).size<=8*1024*1024,'Metadata exceeds 8MB');return JSON.parse(readFileSync(p,'utf8'));}

function validateNativeBuild(e){
  assert(isObject(e)&&e.status==='built'&&e.buildExitCode===0,'Native build evidence is not a completed successful build');
  assert(e.configuration==='Release'&&e.platform==='x64','Native build must be Release x64');
  assert(e.licenseProfile==='commercial','Commercial host acceptance requires native --commercial build evidence');
  sha(e.licensing?.publicKeyPinSha256,'Release public-key pin');
  sha(e.licensing?.cryptoLibSha256,'Release crypto library');
  assert(e.source?.dirty===false&&typeof e.source.commit==='string'&&commitPattern.test(e.source.commit),'Release candidate requires exact clean source commit');
  assert(e.contract?.schemaVersion===1&&Number.isInteger(e.contract.bindingRevision)&&e.contract.bindingRevision>0&&Number.isInteger(e.contract.parameterCount)&&e.contract.parameterCount>0,'Invalid native parameter contract');
  sha(e.binary?.sha256,'Native binary');
  assert(Number.isSafeInteger(e.binary?.bytes)&&e.binary.bytes>0,'Invalid native binary size');
}
export async function candidateFromFiles({nativeEvidence,nativeBinary,panelArchive},expectedContract){
  const e=readJson(nativeEvidence);validateNativeBuild(e);
  assert(isObject(expectedContract)&&expectedContract.schemaVersion===e.contract.schemaVersion&&expectedContract.bindingRevision===e.contract.bindingRevision&&expectedContract.parameters?.length===e.contract.parameterCount,'Native contract does not match selected source contract');
  const actualNativeSize=file(nativeBinary).size;
  assert(actualNativeSize===e.binary.bytes&&await hashFile(nativeBinary)===e.binary.sha256,'Native binary does not match build evidence');
  const bytes=readFileSync(nativeBinary);assert(bytes.length>=64&&bytes.toString('ascii',0,2)==='MZ','Native binary must be a PE DLL');
  const pe=bytes.readUInt32LE(60);assert(pe>=64&&pe+24<=bytes.length&&bytes.toString('ascii',pe,pe+4)==='PE\0\0'&&bytes.readUInt16LE(pe+4)===0x8664&&(bytes.readUInt16LE(pe+22)&0x2000)!==0,'Native binary must be AMD64 PE DLL');
  const panelSha=await hashFile(panelArchive);
  return {sourceCommit:e.source.commit,contract:{schemaVersion:e.contract.schemaVersion,bindingRevision:e.contract.bindingRevision,parameterCount:e.contract.parameterCount},nativeEvidenceSha256:await hashFile(nativeEvidence),nativeSha256:e.binary.sha256,panelSha256:panelSha};
}
export function newReport(candidate,evidenceType='operator-host'){
  assert(evidenceType==='operator-host'||evidenceType==='synthetic-fixture','Unknown evidence type');
  return {schema:1,evidenceType,candidate,hardware:Object.fromEntries(hardwareKeys.map(id=>[id,{
    operator:'',date:'',osVersion:'',premiereVersion:'',ameVersion:'',gpuModel:'',driverVersion:'',renderBackend:'',installedNativeSha256:'',installedPanelArchiveSha256:'',
    observations:Object.fromEntries(checkKeys.map(k=>[k,{status:'NOT_TESTED',observed:'',artifacts:[],metrics:null}]))
  }]))};
}
function candidateEqual(got,expected){
  sameKeys(got,['sourceCommit','contract','nativeEvidenceSha256','nativeSha256','panelSha256'],'candidate');
  sameKeys(got.contract,['schemaVersion','bindingRevision','parameterCount'],'contract');
  assert(got.sourceCommit===expected.sourceCommit&&got.nativeEvidenceSha256===expected.nativeEvidenceSha256&&got.nativeSha256===expected.nativeSha256&&got.panelSha256===expected.panelSha256&&got.contract.schemaVersion===expected.contract.schemaVersion&&got.contract.bindingRevision===expected.contract.bindingRevision&&got.contract.parameterCount===expected.contract.parameterCount,'Report belongs to a different candidate, source or parameter contract');
}
async function checkArtifact(artifact,folder){
  assert(isObject(artifact),'Invalid artifact');sameKeys(artifact,['kind','file','sha256'],'artifact');
  assert(['log','render','benchmark'].includes(artifact.kind),'Invalid artifact type');
  const local=requiredString(artifact.file,'Artifact file');sha(artifact.sha256,'Artifact');
  // Relative and resolved within evidence root. Do not follow arbitrary external
  // file paths, UNC shares, symlink escapes or special device files.
  assert(!path.isAbsolute(local)&&!/[:\\]/.test(local)&&local.split('/').every(p=>p&&p!=='.'&&p!=='..'),'Artifact must be a safe relative path');
  const real=realpathSync(path.resolve(folder,local));
  const relative=path.relative(folder,real);
  assert(relative&&relative!=='..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative),'Artifact escapes evidence directory');
  assert(await hashFile(real)===artifact.sha256,'Artifact hash mismatch: '+local);
  return artifact.kind;
}
export async function assessReport(report,candidate,evidenceRoot){
  assert(isObject(report)&&report.schema===1,'Unsupported acceptance schema');
  assert(report.evidenceType==='operator-host'||report.evidenceType==='synthetic-fixture','Unknown evidence type');
  candidateEqual(report.candidate,candidate);sameKeys(report.hardware,hardwareKeys,'hardware');
  const folder=realpathSync(evidenceRoot),counts={PASS:0,FAIL:0,NOT_TESTED:0,BLOCKED:0};
  const incomplete=[];
  for(const id of hardwareKeys){
    const h=report.hardware[id];assert(isObject(h),'Invalid hardware receipt: '+id);sameKeys(h.observations,checkKeys,id+' checks');
    const started=Object.values(h.observations).some(o=>o?.status!=='NOT_TESTED');
    if(started){
      for(const key of ['operator','date','osVersion','premiereVersion','ameVersion','gpuModel','driverVersion','renderBackend']) requiredString(h[key],id+' '+key);
      assert(/^\d{4}-\d{2}-\d{2}$/.test(h.date)&&Number.isFinite(Date.parse(h.date))&&new Date(h.date).toISOString().slice(0,10)===h.date,id+' invalid observation date');
      assert(h.renderBackend===({'windows-cpu':'CPU','windows-nvidia':'CUDA','windows-amd':'OpenCL'})[id],id+' wrong observed rendering backend');
      assert(h.installedNativeSha256===candidate.nativeSha256&&h.installedPanelArchiveSha256===candidate.panelSha256,id+' installed candidate hash mismatch');
    }
    for(const key of checkKeys){
      const o=h.observations[key];assert(isObject(o)&&typeof o.status==='string'&&Object.hasOwn(counts,o.status),`${id}/${key}: invalid status`);
      counts[o.status]++;assert(Array.isArray(o.artifacts),`${id}/${key}: artifacts must be an array`);
      if(o.status!=='NOT_TESTED')requiredString(o.observed,`${id}/${key}: actual behavior`);
      const kinds=[];for(const a of o.artifacts)kinds.push(await checkArtifact(a,folder));
      if(o.status==='PASS'||o.status==='FAIL')assert(kinds.includes(checks[key][1]),`${id}/${key}: missing ${checks[key][1]} artifact`);
      if(o.status==='PASS'&&checks[key][1]==='benchmark'){
        const m=o.metrics;
        assert(isObject(m)&&Number.isSafeInteger(m.frames)&&m.frames>0&&Number.isFinite(m.elapsedSeconds)&&m.elapsedSeconds>0&&Number.isFinite(m.peakRamMiB)&&m.peakRamMiB>=0&&Number.isFinite(m.baselineRamMiB)&&m.baselineRamMiB>=0&&Number.isFinite(m.finalRamMiB)&&m.finalRamMiB>=0,`${id}/${key}: measured frames, elapsed time and RAM samples required`);
        assert(m.peakRamMiB>=Math.max(m.baselineRamMiB,m.finalRamMiB),`${id}/${key}: peak RAM below recorded samples`);
        if(id!=='windows-cpu')assert(Number.isFinite(m.peakGpuMiB)&&m.peakGpuMiB>=0,`${id}/${key}: observed GPU memory required`);
        const dims={'resolution-1080p':[1920,1080],'resolution-4k':[3840,2160],'resolution-8k':[7680,4320]}[key];
        if(dims)assert(m.width===dims[0]&&m.height===dims[1],`${id}/${key}: wrong benchmark dimensions`);
      }
      if(o.status!=='PASS')incomplete.push(`${id}/${key}:${o.status}`);
    }
  }
  // This tool validates recorded evidence, not whether screenshots actually
  // depict claimed hardware results; never issue a real-host PASS verdict.
  const status=report.evidenceType==='synthetic-fixture'?'SYNTHETIC_ONLY':incomplete.length?'HOST_EVIDENCE_INCOMPLETE':'OPERATOR_EVIDENCE_COMPLETE_REVIEW_REQUIRED';
  return {status,counts,incomplete,hostCertification:'NOT_AUTOMATED',releaseAuthorized:false,candidate};
}
async function main(){
  const [action,...args]=process.argv.slice(2);
  const opts={};for(let i=0;i<args.length;i+=2){assert(['--native-evidence','--native-binary','--panel-archive','--contract','--report'].includes(args[i])&&args[i+1]&&!Object.hasOwn(opts,args[i]),'Invalid option '+args[i]);opts[args[i]]=args[i+1];}
  for(const key of ['--native-evidence','--native-binary','--panel-archive','--contract','--report'])assert(opts[key],`Missing ${key}`);
  const c=await candidateFromFiles({nativeEvidence:opts['--native-evidence'],nativeBinary:opts['--native-binary'],panelArchive:opts['--panel-archive']},readJson(opts['--contract']));
  if(action==='init') {writeFileSync(opts['--report'],JSON.stringify(newReport(c),null,2)+'\n',{flag:'wx'});console.log('Created blank, untested host acceptance report');return;}
  assert(action==='check','Usage: node qa/host-acceptance.mjs init|check --native-evidence FILE --native-binary FILE --panel-archive FILE --contract FILE --report FILE');
  const result=await assessReport(readJson(opts['--report']),c,path.dirname(path.resolve(opts['--report'])));console.log(JSON.stringify(result,null,2));
  // Incomplete or synthetic evidence is always a nonzero gate outcome.
  if(result.status!=='OPERATOR_EVIDENCE_COMPLETE_REVIEW_REQUIRED')process.exitCode=2;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error(e.message);process.exitCode=1;});
