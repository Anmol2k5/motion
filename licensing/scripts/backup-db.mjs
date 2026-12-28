// Local operator-only SQLite online snapshot + verified restore into a NEW
// private directory. Never copy signing PEM, seed, bearer or webhook secret.
// Production operator must separately retain their original signing/derivation
// material in approved encrypted secret custody.
import { DatabaseSync,backup } from 'node:sqlite';
import { lstatSync,realpathSync,mkdirSync,chmodSync,readFileSync,writeFileSync,copyFileSync,rmSync,constants } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname,resolve,relative,isAbsolute,sep,join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const sha=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
const DATABASE='licenses.db',RECEIPT='backup-info.json';
function external(path){
  if(typeof path!=='string'||!isAbsolute(path))throw new Error('Choose absolute private paths');
  const p=resolve(path),rel=relative(root,p);
  if(rel!=='..'&&!rel.startsWith('..'+sep)&&!isAbsolute(rel))throw new Error('Do not store license databases or backups inside source repository');
  return p;
}
function privatePath(path,kind){
  if(process.platform==='win32')throw new Error('Automated backup permission verification is currently POSIX only; use an operator-verified NTFS private backup procedure');
  const s=lstatSync(path);
  if((kind==='directory'?!s.isDirectory():!s.isFile())||(s.mode&0o077)!==0||s.uid!==process.getuid()||realpathSync(path)!==path)
    throw new Error('Require non-symlinked, owner-only '+kind);
}
function dbCheck(file){
  privatePath(file,'file');
  const db=new DatabaseSync(file,{readOnly:true});
  try{
    if(db.prepare('PRAGMA user_version').get().user_version!==1)throw new Error('Unexpected source licensing database schema');
    if(db.prepare('PRAGMA integrity_check').all().some(row=>row.integrity_check!=='ok')||
       db.prepare('PRAGMA foreign_key_check').all().length!==0)throw new Error('Licensing database integrity check failed');
    for(const table of ['licenses','activations','orders','purchase_claims','audit_log','webhook_events','trials']){
      if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table))
        throw new Error('Licensing database is missing expected tables');
    }
  }finally{db.close();}
}
async function newPrivateDirectory(target,work){
  privatePath(dirname(target),'directory');
  mkdirSync(target,{mode:0o700}); // exclusive; never overwrite existing backup
  let complete=false;
  try{const result=await work();complete=true;return result;}
  finally{if(!complete)rmSync(target,{recursive:true,force:true});}
}
export async function createBackup(source,dest){
  source=external(source);dest=external(dest);
  privatePath(dirname(source),'directory');dbCheck(source);
  return newPrivateDirectory(dest,async()=>{
    const file=join(dest,DATABASE),db=new DatabaseSync(source,{readOnly:true});
    try{await backup(db,file);}finally{db.close();}
    chmodSync(file,0o600);dbCheck(file);
    const evidence={schema:1,kind:'statemotion-sqlite-snapshot',databaseSchema:1,file:DATABASE,
      createdAt:new Date().toISOString(),bytes:lstatSync(file).size,sha256:sha(file),containsCredentials:false,
      // Existing device/claim hashes and audit records are private customer data.
      requiresOriginalSigningAndDerivationSecrets:true};
    writeFileSync(join(dest,RECEIPT),JSON.stringify(evidence,null,2)+'\n',{mode:0o600,flag:'wx'});
    privatePath(dest,'directory');
    return evidence;
  });
}
export async function restoreBackup(source,dest){
  source=external(source);dest=external(dest);
  privatePath(source,'directory');privatePath(join(source,RECEIPT),'file');
  const file=join(source,DATABASE),receiptFile=join(source,RECEIPT);
  if(lstatSync(receiptFile).size>8192)throw new Error('Backup receipt too large');
  const r=JSON.parse(readFileSync(receiptFile,'utf8'));
  if(r.schema!==1||r.kind!=='statemotion-sqlite-snapshot'||r.databaseSchema!==1||r.file!==DATABASE||
     !/^[a-f0-9]{64}$/.test(r.sha256??'')||r.containsCredentials!==false)throw new Error('Invalid backup receipt');
  dbCheck(file);
  if(sha(file)!==r.sha256||lstatSync(file).size!==r.bytes)throw new Error('Backup bytes do not match receipt');
  return newPrivateDirectory(dest,async()=>{
    const restored=join(dest,DATABASE);
    copyFileSync(file,restored,constants.COPYFILE_EXCL);chmodSync(restored,0o600);
    if(sha(restored)!==r.sha256)throw new Error('Restored database failed checksum verification');
    dbCheck(restored);
    return {restored:true,sha256:r.sha256,requiresOriginalSigningAndDerivationSecrets:true};
  });
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  process.umask(0o077);
  try{
    if(process.argv.length!==5||!['backup','restore'].includes(process.argv[2]))
      throw new Error('Usage: node licensing/scripts/backup-db.mjs backup|restore <absolute source path> <new absolute private directory>');
    console.log(JSON.stringify(await (process.argv[2]==='backup'?createBackup:restoreBackup)(process.argv[3],process.argv[4]),null,2));
  }catch(e){console.error('Backup/restore failed: '+e.message);process.exitCode=1;}
}
