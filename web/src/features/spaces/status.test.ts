import { describe, expect, it } from 'vitest';
import type { Space } from '@/data/api';
import { spaceStatus, storySpaces } from './status';

const sp = (id: string, o: Partial<Space> = {}): Space => ({
  id,
  title: id,
  initial: id[0]!,
  colour: '#fff',
  about: '',
  status: 'open',
  joined: true,
  live: false,
  activity: '',
  ...o,
});

describe('space status', () => {
  it('a live room wins, then unseen posts, otherwise caught up', () => {
    expect(spaceStatus(sp('a', { live: true, fresh: true }), [], [])).toBe('live');
    expect(spaceStatus(sp('b', { fresh: true }), [], [])).toBe('new');
    expect(spaceStatus(sp('c'), [], [])).toBe('caught-up');
  });
  it('looking at a space clears its new posts', () => {
    expect(spaceStatus(sp('b', { fresh: true }), ['b'], [])).toBe('caught-up');
  });
  it('a muted space never rings', () => {
    expect(spaceStatus(sp('a', { live: true }), [], ['a'])).toBe('caught-up');
  });
  it('the strip puts live first, then new, then caught up, and drops quiet spaces you did not favourite', () => {
    const all = [sp('quiet'), sp('fav'), sp('new', { fresh: true }), sp('live', { live: true }), sp('other')];
    expect(storySpaces(all, ['fav'], [], []).map((s) => s.id)).toEqual(['live', 'new', 'fav']);
  });
  it('keeps the space you are in, even if quiet', () => {
    expect(storySpaces([sp('quiet'), sp('x')], [], [], [], 'quiet').map((s) => s.id)).toEqual(['quiet']);
  });
});
