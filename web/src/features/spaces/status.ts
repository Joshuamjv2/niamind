import type { Space } from '@/data/api';

/**
 * What a space has for you, as a state and never a number:
 *   live       a room is open right now
 *   new        there are posts you have not looked at yet
 *   caught-up  nothing to see (also anything you muted)
 */
export type SpaceStatus = 'live' | 'new' | 'caught-up';

export function spaceStatus(s: Space, seen: string[], muted: string[]): SpaceStatus {
  if (muted.includes(s.id)) return 'caught-up';
  if (s.live) return 'live';
  if (s.fresh && !seen.includes(s.id)) return 'new';
  return 'caught-up';
}

const rank: Record<SpaceStatus, number> = { live: 0, new: 1, 'caught-up': 2 };

/** The spaces shown in the story strip: favourites, anything live or new, and the one you are in. Live first, then new, then caught up. */
export function storySpaces(
  spaces: Space[],
  favourites: string[],
  seen: string[],
  muted: string[],
  selected?: string,
): Space[] {
  const status = (s: Space) => spaceStatus(s, seen, muted);
  return spaces
    .filter((s) => favourites.includes(s.id) || s.id === selected || status(s) !== 'caught-up')
    .map((s, i) => ({ s, i }))
    .sort(
      (a, b) =>
        rank[status(a.s)] - rank[status(b.s)] ||
        Number(favourites.includes(b.s.id)) - Number(favourites.includes(a.s.id)) ||
        a.i - b.i,
    )
    .map((x) => x.s);
}
