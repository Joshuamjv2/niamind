import { describe, expect, it } from 'vitest';
import { clip, clock, draftToRem, dueKey, isoDay, pageDate, remDraftOf, remSummary, remText, timeText } from './dates';

const NOW = new Date(2026, 11, 9, 14, 30); // Wed 9 Dec 2026, 14:30 local

describe('dates', () => {
  it('uses the local day, not UTC', () => {
    expect(isoDay(0, new Date(2026, 11, 9, 0, 5))).toBe('2026-12-09');
    expect(isoDay(1, new Date(2026, 11, 31, 23, 59))).toBe('2027-01-01');
  });
  it('says times the way people do', () => {
    expect(timeText('08:00')).toBe('8 am');
    expect(timeText('19:30')).toBe('7:30 pm');
    expect(timeText('00:00')).toBe('12 am');
    expect(timeText('12:00')).toBe('12 pm');
  });
  it('words a reminder', () => {
    expect(remText({ kind: 'once', date: '2026-12-09', time: '19:00' }, NOW)).toBe('Today, 7 pm');
    expect(remText({ kind: 'once', date: '2026-12-10', time: '08:00' }, NOW)).toBe('Tomorrow, 8 am');
    expect(remText({ kind: 'once', date: '2026-12-12', time: '08:00' }, NOW)).toBe('Sat 12 Dec, 8 am');
    expect(remText({ kind: 'daily', date: '', time: '21:00' }, NOW)).toBe('Every day, 9 pm');
    expect(remText(null, NOW)).toBe('');
  });
  it('summarises a reminder in a sentence', () => {
    expect(remSummary(null, NOW)).toBe('No reminder for this one.');
    expect(remSummary({ kind: 'once', date: '2026-12-09', time: '19:00' }, NOW)).toBe(
      'We will remind you today at 7 pm.',
    );
    expect(remSummary({ kind: 'once', date: '2026-12-12', time: '08:00' }, NOW)).toBe(
      'We will remind you on Sat 12 Dec at 8 am.',
    );
    expect(remSummary({ kind: 'daily', date: '', time: '08:00' }, NOW)).toBe('We will remind you every day at 8 am.');
  });
  it('round-trips a reminder through the sheet draft', () => {
    for (const rem of [
      null,
      { kind: 'daily', date: '', time: '13:00' },
      { kind: 'once', date: '2026-12-09', time: '08:00' },
      { kind: 'once', date: '2026-12-25', time: '19:00' },
    ] as const) {
      expect(draftToRem(remDraftOf(rem, NOW))).toEqual(rem);
    }
    expect(remDraftOf({ kind: 'once', date: '2026-12-10', time: '08:00' }, NOW).mode).toBe('tomorrow');
  });
  it('knows when a reminder is due, once per occurrence', () => {
    expect(dueKey({ kind: 'once', date: '2026-12-09', time: '14:00' }, NOW)).toBe('once:2026-12-09T14:00');
    expect(dueKey({ kind: 'once', date: '2026-12-09', time: '19:00' }, NOW)).toBeNull();
    expect(dueKey({ kind: 'once', date: '2026-12-08', time: '19:00' }, NOW)).toBe('once:2026-12-08T19:00');
    expect(dueKey({ kind: 'daily', date: '', time: '08:00' }, NOW)).toBe('daily:2026-12-09');
    expect(dueKey({ kind: 'daily', date: '', time: '21:00' }, NOW)).toBeNull();
    expect(dueKey(null, NOW)).toBeNull();
  });
  it('labels page dates', () => {
    expect(pageDate(new Date(2026, 11, 9, 8).getTime(), NOW)).toBe('Today');
    expect(pageDate(new Date(2026, 11, 8, 23).getTime(), NOW)).toBe('Yesterday');
    expect(pageDate(new Date(2026, 11, 5, 9).getTime(), NOW)).toBe('Sat 5 Dec');
    expect(pageDate(new Date(2025, 11, 5, 9).getTime(), NOW)).toBe('Fri 5 Dec 2025');
  });
  it('clips and times', () => {
    expect(clip('a\n  b   c', 80)).toBe('a b c');
    expect(clip('abcdefghij', 5)).toBe('abcd…');
    expect(clock(12)).toBe('0:12');
    expect(clock(75)).toBe('1:15');
  });
});
