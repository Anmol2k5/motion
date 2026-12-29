// No VideoTrack lock query in @adobe/premierepro 26.3. Never infer locking
// from mute state. Check documented clip flags, then respect host refusal.
export class EditBlocked extends Error {}

export async function assertClipEnabled(item:{isDisabled?:()=>Promise<boolean>}){
  if(typeof item.isDisabled!=='function')return;
  let disabled:boolean;
  try{disabled=await item.isDisabled();}
  catch{throw new EditBlocked('Cannot check clip state. Refresh the selection.');}
  if(disabled)throw new EditBlocked('Enable this video clip before applying motion.');
}

export async function assertOnline(media:{isOffline?:()=>Promise<boolean>}){
  if(typeof media?.isOffline!=='function')return;
  let offline:boolean;
  try{offline=await media.isOffline();}
  catch{throw new EditBlocked('Cannot check media status. Refresh the selection.');}
  if(offline)throw new EditBlocked('Media is offline. Relink the clip before applying motion.');
}
