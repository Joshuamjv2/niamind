import { describe, expect, it } from 'vitest';
import { DEFAULT_LOOK, isDefaultLook, keepLook, surprise, wordsStyle } from './look';

describe('page look', () => {
  it('stores nothing for an untouched page', () => {
    expect(isDefaultLook(undefined)).toBe(true);
    expect(keepLook({ ...DEFAULT_LOOK })).toBeUndefined();
    expect(keepLook({ ...DEFAULT_LOOK, mood: 'Okay' })).toEqual({ ...DEFAULT_LOOK, mood: 'Okay' });
  });
  it('uses light words on dark colours and ruled lines on paper', () => {
    expect(wordsStyle({ ...DEFAULT_LOOK, bg: '#1B2240' }).fg).toBe('#FFFDF8');
    expect(wordsStyle({ ...DEFAULT_LOOK, bg: '#F5C242' }).fg).toBe('#1B2240');
    const paper = wordsStyle(DEFAULT_LOOK);
    expect(paper.paper).toBe(true);
    expect(paper.bg).toContain('repeating-linear-gradient');
  });
  it('sizes the words by font and size, like the design', () => {
    expect(wordsStyle({ ...DEFAULT_LOOK, font: 'hand', size: 'big' }).fz).toBe(46);
    expect(wordsStyle({ ...DEFAULT_LOOK, font: 'display', size: 'small' }).fz).toBe(24);
  });
  it('surprise always gives a complete look', () => {
    for (let i = 0; i < 20; i++) {
      const l = surprise();
      expect(['hand', 'plain', 'display']).toContain(l.font);
      expect(l.bg).toBeTruthy();
    }
  });
});
