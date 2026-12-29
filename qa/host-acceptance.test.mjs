// Deliberately synthetic receipts: exercise integrity and evidence gates, never
// represent these files as Adobe-host observations.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,symlinkSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {candidateFromFiles,newReport,assessReport,matrix,checks} from './host-acceptance.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const dir=mkdtempSync(path.join(tmpdir(),'statemotion-acceptance-fixture-'));
try {
  const bundle=path.join(dir,'bundle');mkdirSync(bundle);
  const nativeEvidence=path.join(bundle,'evidence.json'),nativeBinary=path.join(bundle,'StateMotion.aex'),panelArchive=path.join(bundle,'panel.zip');
  const contractPath=path.join(bundle,'contract.json'),reportPath=path.join(bundle,'report.json');
  const contract={schemaVersion:1,bindingRevision:6,parameters:[{},{}]};
  const fakePE=Buffer.alloc(256);fakePE.write('MZ');fakePE.writeUInt32LE(128,60);fakePE.write('PE\0\0',128);fakePE.writeUInt16LE(0x8664,132);fakePE.writeUInt16LE(0x2000,150);
  writeFileSync(nativeBinary,fakePE);writeFileSync(panelArchive,'SYNTHETIC fixture archive, not a real panel');
  writeFileSync(contractPath,JSON.stringify(contract));
  const e={status:'built',buildExitCode:0,configuration:'Release',platform:'x64',licenseProfile:'commercial',licensing:{publicKeyPinSha256:'a'.repeat(64),cryptoLibSha256:'b'.repeat(64)},source:{commit:'a'.repeat(40),dirty:false},contract:{schemaVersion:1,bindingRevision:6,parameterCount:2},binary:{sha256:sha(fakePE),bytes:fakePE.length}};
  writeFileSync(nativeEvidence,JSON.stringify(e));
  const source={nativeEvidence,nativeBinary,panelArchive};
  const c=await candidateFromFiles(source,contract);
  const blank=newReport(c);
  const initial=await assessReport(blank,c,bundle);
  assert.equal(initial.status,'HOST_EVIDENCE_INCOMPLETE');
  assert.equal(initial.counts.NOT_TESTED,45);
  assert.equal(initial.releaseAuthorized,false);
  const synthetic=newReport(c,'synthetic-fixture');
  const data='synthetic mock evidence bytes, never operator evidence';
  writeFileSync(path.join(bundle,'fixture.log'),data);
  for(const id of Object.keys(matrix)) {
    const row=synthetic.hardware[id];
    Object.assign(row,{operator:'synthetic QA fixture',date:'2026-01-01',osVersion:'fixture',premiereVersion:'fixture',ameVersion:'fixture',gpuModel:'fixture',driverVersion:'fixture',renderBackend:({'windows-cpu':'CPU','windows-nvidia':'CUDA','windows-amd':'OpenCL'})[id],installedNativeSha256:c.nativeSha256,installedPanelArchiveSha256:c.panelSha256});
    for(const [key,[,kind]] of Object.entries(checks)){
      row.observations[key]={status:'PASS',observed:'SYNTHETIC ONLY',artifacts:[{kind,file:'fixture.log',sha256:sha(data)}],metrics:kind==='benchmark'?{frames:100,elapsedSeconds:8,peakRamMiB:50,baselineRamMiB:35,finalRamMiB:40,peakGpuMiB:80,width:{'resolution-1080p':1920,'resolution-4k':3840,'resolution-8k':7680}[key],height:{'resolution-1080p':1080,'resolution-4k':2160,'resolution-8k':4320}[key]}:null};
    }
  }
  const done=await assessReport(synthetic,c,bundle);
  assert.equal(done.status,'SYNTHETIC_ONLY');assert.equal(done.counts.PASS,45);assert.equal(done.hostCertification,'NOT_AUTOMATED');assert.equal(done.releaseAuthorized,false);
  const corrupt=async(change,error)=>{const r=structuredClone(synthetic);change(r);await assert.rejects(assessReport(r,c,bundle),error);};
  await corrupt(r=>r.candidate.nativeSha256='0'.repeat(64),/different candidate/);
  await corrupt(r=>r.candidate.contract.parameterCount=70,/different candidate/);
  await corrupt(r=>delete r.hardware['windows-amd'],/missing/);
  await corrupt(r=>delete r.hardware['windows-cpu'].observations.world8,/missing/);
  await corrupt(r=>r.hardware['windows-cpu'].observations.world8.status=['PASS'],/invalid status/);
  await corrupt(r=>r.hardware['windows-cpu'].observations.stress.metrics.peakRamMiB=37,/peak RAM/);
  await corrupt(r=>r.hardware['windows-cpu'].observations.stress.metrics.baselineRamMiB=60,/peak RAM/);
  await corrupt(r=>r.hardware['windows-cpu'].observations.world8.artifacts=[],/missing render artifact/);
  await corrupt(r=>r.hardware['windows-cpu'].observations.world8.artifacts[0].sha256='0'.repeat(64),/hash mismatch/);
  await corrupt(r=>r.hardware['windows-cpu'].observations.world8.artifacts[0].file='../outside.log',/safe relative path/);
  await corrupt(r=>r.hardware['windows-amd'].installedNativeSha256='0'.repeat(64),/installed candidate hash mismatch/);
  await corrupt(r=>r.hardware['windows-cpu'].observations.world8.observed='',/actual behavior/);
  await corrupt(r=>r.hardware['windows-nvidia'].renderBackend='CPU',/wrong observed rendering backend/);
  await corrupt(r=>r.hardware['windows-amd'].date='2026-02-30',/invalid observation date/);
  await corrupt(r=>r.hardware['windows-cpu'].observations['resolution-8k'].metrics.width=1920,/wrong benchmark/);
  await corrupt(r=>r.hardware['windows-amd'].observations['resolution-4k'].metrics.peakGpuMiB=undefined,/GPU memory/);
  await corrupt(r=>r.hardware['windows-cpu'].observations.stress.metrics.elapsedSeconds=0,/measured frames/);
  const outside=path.join(dir,'outside.log');writeFileSync(outside,data);
  try{symlinkSync(outside,path.join(bundle,'escaped.log'),'file');await corrupt(r=>r.hardware['windows-cpu'].observations.world8.artifacts[0].file='escaped.log',/escapes evidence/);}catch(err){if(!['EPERM','EACCES','ENOTSUP'].includes(err.code))throw err;}
  writeFileSync(nativeBinary,'wrong binary');await assert.rejects(candidateFromFiles(source,contract),/does not match/);writeFileSync(nativeBinary,fakePE);
  await assert.rejects(candidateFromFiles(source,{...contract,bindingRevision:5}),/contract does not match/);
  writeFileSync(nativeEvidence,JSON.stringify({...e,licenseProfile:'development'}));await assert.rejects(candidateFromFiles(source,contract),/commercial/);writeFileSync(nativeEvidence,JSON.stringify(e));
  writeFileSync(nativeEvidence,JSON.stringify({...e,source:{...e.source,dirty:true}}));await assert.rejects(candidateFromFiles(source,contract),/clean source/);writeFileSync(nativeEvidence,JSON.stringify(e));
  writeFileSync(nativeEvidence,JSON.stringify({...e,source:{...e.source,commit:[e.source.commit]}}));
  await assert.rejects(candidateFromFiles(source,contract),/clean source/);
  writeFileSync(nativeEvidence,JSON.stringify(e));
  const args=['--native-evidence',nativeEvidence,'--native-binary',nativeBinary,'--panel-archive',panelArchive,'--contract',contractPath,'--report',reportPath];
  const invoke=action=>spawnSync(process.execPath,[path.join(import.meta.dirname,'host-acceptance.mjs'),action,...args],{encoding:'utf8'});
  assert.equal(invoke('init').status,0);
  assert.equal(invoke('init').status,1,'must not overwrite existing operator report');
  assert.equal(invoke('check').status,2,'blank report must be incomplete');
  writeFileSync(reportPath,JSON.stringify(synthetic));
  assert.equal(invoke('check').status,2,'synthetic receipt cannot pass real host gate');
  assert.equal(readFileSync(reportPath,'utf8'),JSON.stringify(synthetic),'validation must not change operator report');
  console.log('PASS host acceptance candidate integrity, 45-gate matrix, synthetic segregation and incomplete-report semantics');
} finally {rmSync(dir,{recursive:true,force:true});}
