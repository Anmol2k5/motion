// Audio and video clip items both expose getComponentChain and append actions.
// Premiere's documented VideoClipTrackItem has two video-only transition
// methods absent from AudioClipTrackItem. Inspect presence only: never create
// a transition or infer the media type from an English label or file extension.
// Unknown host item shapes are intentionally ineligible.
import type {VideoClipTrackItem} from '@adobe/premierepro';
export function isVideoClipTrackItem(item:unknown):item is VideoClipTrackItem {
  if(!item || typeof item!=='object')return false;
  try {
    const video=item as Partial<VideoClipTrackItem>;
    return typeof video.getComponentChain==='function'
      && typeof video.createAddVideoTransitionAction==='function'
      && typeof video.createRemoveVideoTransitionAction==='function';
  } catch {
    return false;
  }
}

// Both audio and video items expose component chains and append actions.
// Never use either as media identification or compare a Guid with a numeric enum.
type MediaItem = {
  getComponentChain?: () => Promise<unknown>;
  createAddVideoTransitionAction?: unknown;
  getMediaType?: () => Promise<unknown>;
};
type SequenceTracks = {
  getVideoTrack?: (index: number) => Promise<{getMediaType?: () => Promise<unknown>}>;
};
function guid(value: unknown): string {
  if (typeof value !== 'string' && (!value || typeof value !== 'object')) return '';
  const id = String(value).trim().toLowerCase();
  if (id.startsWith('[object ') || /^\{?0{8}-0{4}-0{4}-0{4}-0{12}\}?$/.test(id)) return '';
  return id;
}

// Some older hosts expose the method but reject calls. Do not let one
// unavailable media type block the other clips in the selection.
async function mediaType(item: MediaItem | undefined): Promise<string> {
  try { return guid(await item?.getMediaType?.()); }
  catch { return ''; }
}

export async function videoSelection<T extends MediaItem>(seq: SequenceTracks, selection: T[]): Promise<T[]> {
  const video: T[] = [];
  let reference: string | undefined;
  for (const item of selection) {
    if(!item)continue;
    let legacyVideo=false,canCheckMedia=false;
    try{
      if(typeof item.getComponentChain!=='function')continue;
      legacyVideo=typeof item.createAddVideoTransitionAction==='function';
      canCheckMedia=typeof item.getMediaType==='function'&&typeof seq.getVideoTrack==='function';
    }catch{continue;} // stale UXP proxy
    if(!canCheckMedia&&isVideoClipTrackItem(item)){video.push(item);continue;}
    if(canCheckMedia){
      if (reference === undefined) {
        try { reference = await mediaType(await seq.getVideoTrack!(0)); }
        catch { reference = ''; }
      }
      const type = reference ? await mediaType(item) : '';
      if (reference && type) {
        if (reference === type) video.push(item);
        continue;
      }
    }
    // Video-only method in the Premiere UXP declarations. Never invoke it.
    if(legacyVideo)video.push(item);
  }
  return video;
}
