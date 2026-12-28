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
    if (typeof item?.getComponentChain !== 'function') continue;
    if (typeof item.getMediaType === 'function' && typeof seq.getVideoTrack === 'function') {
      if (reference === undefined) {
        try { reference = await mediaType(await seq.getVideoTrack(0)); }
        catch { reference = ''; }
      }
      const type = reference ? await mediaType(item) : '';
      if (reference && type) {
        if (reference === type) video.push(item);
        continue;
      }
    }
    // Video-only method in the Premiere UXP declarations. Never invoke it.
    if (typeof item.createAddVideoTransitionAction === 'function') video.push(item);
  }
  return video;
}
