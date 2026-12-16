import { endsLabel, inLastMinutes, lengthLabel } from './roomTime';

describe('room time', () => {
  const now = new Date(2026, 11, 16, 20, 0).getTime();
  it('says when a room ends, plainly', () => {
    expect(endsLabel(now + 7 * 60_000 - 5_000, now)).toBe('ends in 7 min');
    expect(endsLabel(now + 80 * 60_000, now)).toBe('ends in 1 hr 20 min');
    expect(endsLabel(now + 120 * 60_000, now)).toBe('ends in 2 hr');
    expect(endsLabel(now + 150 * 60_000, now)).toMatch(/^ends at 10:30/);
    expect(endsLabel(now - 1, now)).toBe('ending now');
  });
  it('knows its last minutes', () => {
    expect(inLastMinutes(now + 9 * 60_000, now)).toBe(true);
    expect(inLastMinutes(now + 11 * 60_000, now)).toBe(false);
    expect(inLastMinutes(undefined, now)).toBe(false);
  });
  it('names lengths', () => {
    expect([15, 30, 60, 120].map(lengthLabel)).toEqual(['15 min', '30 min', '1 hour', '2 hours']);
  });
});
