import { useState } from 'react';
import { PhotoViewer, viewerSource, type ViewerPhoto } from './PhotoViewer';
import type { PostPhoto } from '@/data/api';

/** Photos (from the server) as the viewer wants them. */
export const toViewer = (photos: PostPhoto[], alt: (i: number) => string): ViewerPhoto[] =>
  photos.map((p, i) => ({ key: p.id, ...viewerSource(p.variants), alt: p.alt_text || alt(i) }));

/** A full-screen viewer for some pictures: `open(i)` shows one, and `viewer` goes anywhere in the page. */
export function usePhotoViewer(photos: ViewerPhoto[]) {
  const [index, setIndex] = useState<number | null>(null);
  return { open: setIndex, viewer: <PhotoViewer photos={photos} index={index} onIndex={setIndex} /> };
}
