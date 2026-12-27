import type {premierepro} from '@adobe/premierepro';

type Runtime=Pick<premierepro,'Project'|'Exporter'>;
interface Folder {
 nativePath:string;
 getEntry(name:string):Promise<{read(options:{format:unknown}):Promise<ArrayBuffer>;delete():Promise<void>}>;
}
interface Storage {localFileSystem:{getTemporaryFolder():Promise<Folder>};formats:{binary:unknown}}
export interface SequenceFrame {key:string;url:string;sampleSeconds?:number}
export class SequenceFrameChanged extends Error {
 constructor(){super('Active project or sequence changed during frame capture');this.name='SequenceFrameChanged';}
}
const MAX_JPEG_BYTES=4*1024*1024;
function stableId(value:unknown):string{
 const id=String(value??'');
 if(!id||id==='[object Object]'||id==='undefined')throw Error('Frame source identity unavailable');
 return id;
}
async function activeSequence(runtime:Runtime){
 const project=await runtime.Project.getActiveProject();
 const sequence=await project?.getActiveSequence();
 if(!project||!sequence)throw Error('Active sequence unavailable');
 return {sequence,id:JSON.stringify([stableId(project.guid),stableId(sequence.guid)])};
}

// Avoid browser-only Blob URLs in UXP. Encode the small JPEG in memory so the
// temporary file can be removed immediately, even if the view is detached.
function jpegUrl(bytes:Uint8Array){
 if(bytes.length<4||bytes.length>MAX_JPEG_BYTES||bytes[0]!==255||bytes[1]!==216||bytes[bytes.length-2]!==255||bytes[bytes.length-1]!==217)
  throw Error('Incomplete JPEG frame');
 const table='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
 let out='data:image/jpeg;base64,';
 for(let i=0;i<bytes.length;i+=3){
  const v=(bytes[i]<<16)|(bytes[i+1]<<8)|(bytes[i+2]||0);
  out+=table[v>>>18]+table[(v>>>12)&63]+(i+1<bytes.length?table[(v>>>6)&63]:'=')+(i+2<bytes.length?table[v&63]:'=');
 }
 return out;
}

let serial=0;
export async function sequenceFrame(previous?:string,
 runtime:Runtime=(globalThis as any).require('premierepro'),
 storage:Storage=(globalThis as any).require('uxp').storage):Promise<SequenceFrame|null>{
 if(!runtime.Exporter?.exportSequenceFrame)throw Error('Sequence export unavailable');
 const {sequence,id}=await activeSequence(runtime);
 const time=await sequence.getPlayerPosition();
 if(!/^-?\d+$/.test(String(time.ticks)))throw Error('Invalid playhead position');
 const key=JSON.stringify([id,time.ticks]);
 if(previous===key){if((await activeSequence(runtime)).id!==id)throw new SequenceFrameChanged();return null;}
 const size=await sequence.getFrameSize();
 if(!(Number.isFinite(size.width)&&Number.isFinite(size.height)&&size.width>0&&size.height>0))throw Error('Invalid sequence dimensions');
 const scale=Math.min(1,640/size.width,480/size.height);
 const folder=await storage.localFileSystem.getTemporaryFolder();
 const name='statemotion-'+Date.now()+'-'+(++serial)+'.jpg';
 const directory=folder.nativePath.replace(/\\/g,'/').replace(/\/$/,'')+'/';
 const file=()=>folder.getEntry(name);
 try{
  if((await activeSequence(runtime)).id!==id)throw new SequenceFrameChanged();
  const ok=await runtime.Exporter.exportSequenceFrame(sequence,time,directory+name,directory,
   Math.max(1,Math.round(size.width*scale)),Math.max(1,Math.round(size.height*scale)));
  if(!ok)throw Error('Frame export failed');
  const buffer=await (await file()).read({format:storage.formats.binary});
  // Never present pixels from a previous selection/project as the current
  // sequence. The sampled playhead may legitimately advance during playback.
  if((await activeSequence(runtime)).id!==id)throw new SequenceFrameChanged();
  return {key,url:jpegUrl(new Uint8Array(buffer)),sampleSeconds:Number.isFinite(time.seconds)?time.seconds:undefined};
 }finally{
  try{await (await file()).delete();}catch{/* UXP also clears the temporary folder on exit. */}
 }
}
