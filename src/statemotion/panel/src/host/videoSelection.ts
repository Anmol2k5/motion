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
export function selectedVideoClips(items:readonly unknown[]):VideoClipTrackItem[]{
  return items.filter(isVideoClipTrackItem);
}
