import type { Post } from '@/data/api';
import { clip } from '@/features/journal/dates';

/** A one-line description of any post, for sheets and notes. */
export function snippetOf(p: Post, n = 110): string {
  return clip(
    p.text ?? p.list?.title ?? (p.photos?.length ? 'A photo' : p.kind === 'voice' ? 'A recording' : 'A post'),
    n,
  );
}
