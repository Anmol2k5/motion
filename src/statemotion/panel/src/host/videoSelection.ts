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
  const id = String(value ?? '').trim().toLowerCase();
  return id === '[object object]' ? '' : id;
}

export async function videoSelection<T extends MediaItem>(seq: SequenceTracks, selection: T[]): Promise<T[]> {
  const video: T[] = [];
  let reference: string | undefined;
  for (const item of selection) {
    if (typeof item?.getComponentChain !== 'function') continue;
    if (typeof item.getMediaType === 'function' && typeof seq.getVideoTrack === 'function') {
      if (reference === undefined) {
        const track = await seq.getVideoTrack(0);
        reference = guid(await track?.getMediaType?.());
      }
      const type = guid(await item.getMediaType());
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
