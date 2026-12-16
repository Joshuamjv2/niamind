import { HOUSE_NOTES, noteOfTheDay } from './houseNotes';

describe('notes to self from Niamind', () => {
  it('has enough for a month without repeating', () => {
    expect(HOUSE_NOTES.length).toBeGreaterThanOrEqual(31);
    expect(new Set(HOUSE_NOTES).size).toBe(HOUSE_NOTES.length);
  });

  it('never repeats within a month, for any account', () => {
    for (const account of ['u1', 'u2', 'someone-else']) {
      const month = Array.from({ length: 31 }, (_, d) => noteOfTheDay(account, new Date(2026, 11, d + 1)));
      expect(new Set(month).size).toBe(31);
    }
  });

  it('is steady for a day and differs between accounts and months', () => {
    const day = new Date(2026, 11, 16, 8);
    expect(noteOfTheDay('u1', day)).toBe(noteOfTheDay('u1', new Date(2026, 11, 16, 23)));
    const decA = Array.from({ length: 31 }, (_, d) => noteOfTheDay('u1', new Date(2026, 11, d + 1)));
    const decB = Array.from({ length: 31 }, (_, d) => noteOfTheDay('u2', new Date(2026, 11, d + 1)));
    const janA = Array.from({ length: 31 }, (_, d) => noteOfTheDay('u1', new Date(2027, 0, d + 1)));
    expect(decA).not.toEqual(decB);
    expect(decA).not.toEqual(janA);
  });
});
