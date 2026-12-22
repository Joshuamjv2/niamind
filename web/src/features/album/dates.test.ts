import { byMonth, dayLabel, dayOf, fromWhen, monthLabel, onThisDay } from './dates';

describe('album dates', () => {
  it('names days and months', () => {
    expect(dayLabel('2025-12-15')).toBe('Mon 15 Dec 2025');
    expect(monthLabel('2026-03-02')).toBe('March 2026');
    expect(dayOf(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
  });

  it('groups photos by month, keeping their order', () => {
    const got = byMonth([{ takenOn: '2026-12-14' }, { takenOn: '2026-12-01' }, { takenOn: '2026-11-30' }]);
    expect(got.map((g) => [g.title, g.items.length])).toEqual([
      ['December 2026', 2],
      ['November 2026', 1],
    ]);
  });

  it('finds the nearest year back on this day', () => {
    const items = [
      { takenOn: '2026-12-15' },
      { takenOn: '2023-12-15' },
      { takenOn: '2025-12-15' },
      { takenOn: '2025-12-14' },
    ];
    expect(onThisDay(items, '2026-12-15')).toEqual({ item: { takenOn: '2025-12-15' }, years: 1 });
    expect(onThisDay([{ takenOn: '2026-12-15' }], '2026-12-15')).toBeNull();
  });

  it('says how long ago, kindly', () => {
    expect(fromWhen('2026-03-02', '2026-12-15')).toBe('from March');
    expect(fromWhen('2025-03-02', '2026-12-15')).toBe('from March last year');
    expect(fromWhen('2022-03-02', '2026-12-15')).toBe('from March 2022');
  });
});
