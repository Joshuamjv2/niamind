import type { Reminder } from '@/data/journal/book';

/** Dates and reminders, all in the person's own clock (never UTC: Kampala is three hours ahead). */

const pad = (n: number) => String(n).padStart(2, '0');
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** YYYY-MM-DD for today (offset 0), tomorrow (1), and so on. */
export function isoDay(offset = 0, now: Date = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "8 am", "7:30 pm" */
export function timeText(hhmm: string): string {
  const [hs, ms = '00'] = (hhmm || '08:00').split(':');
  const h = parseInt(hs ?? '8', 10) || 0;
  return `${h % 12 === 0 ? 12 : h % 12}${ms === '00' ? '' : ':' + ms} ${h < 12 ? 'am' : 'pm'}`;
}

/** "Today, 7 pm" · "Tomorrow, 8 am" · "Sat 12 Dec, 8 am" · "Every day, 9 pm" */
export function remText(rem: Reminder, now: Date = new Date()): string {
  if (!rem) return '';
  if (rem.kind === 'daily') return `Every day, ${timeText(rem.time)}`;
  if (rem.date === isoDay(0, now)) return `Today, ${timeText(rem.time)}`;
  if (rem.date === isoDay(1, now)) return `Tomorrow, ${timeText(rem.time)}`;
  const d = new Date(`${rem.date}T12:00:00`);
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}, ${timeText(rem.time)}`;
}

export type RemMode = 'none' | 'today' | 'tomorrow' | 'pick' | 'daily';
export type RemDraft = { mode: RemMode; date: string; time: string };

export function remDraftOf(rem: Reminder, now: Date = new Date()): RemDraft {
  if (!rem) return { mode: 'none', date: isoDay(0, now), time: '08:00' };
  if (rem.kind === 'daily') return { mode: 'daily', date: isoDay(0, now), time: rem.time };
  const mode: RemMode = rem.date === isoDay(0, now) ? 'today' : rem.date === isoDay(1, now) ? 'tomorrow' : 'pick';
  return { mode, date: rem.date, time: rem.time };
}

export function draftToRem(d: RemDraft): Reminder {
  if (d.mode === 'none') return null;
  if (d.mode === 'daily') return { kind: 'daily', date: '', time: d.time };
  return { kind: 'once', date: d.date, time: d.time };
}

/** "We will remind you today at 7 pm." */
export function remSummary(rem: Reminder, now: Date = new Date()): string {
  if (!rem) return 'No reminder for this one.';
  const t = remText(rem, now)
    .replace(/^Every day, /, 'every day at ')
    .replace(/^(Today|Tomorrow), /, (_, w: string) => `${w.toLowerCase()} at `)
    .replace(/^([A-Z][a-z]{2} \d+ [A-Z][a-z]{2}), /, 'on $1 at ');
  return `We will remind you ${t}.`;
}

/**
 * If this reminder is due right now, a key naming this occurrence (so it fires once, not every check);
 * otherwise null. A reminder missed while the app was closed fires when it is next opened.
 */
export function dueKey(rem: Reminder, now: Date = new Date()): string | null {
  if (!rem) return null;
  const clock = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  if (rem.kind === 'daily') return clock >= rem.time ? `daily:${isoDay(0, now)}` : null;
  const stamp = `${rem.date}T${rem.time}`;
  return stamp <= `${isoDay(0, now)}T${clock}` ? `once:${stamp}` : null;
}

/** "Today", "Yesterday", "Sat 5 Dec" (with the year when it is not this one) */
export function pageDate(ts: number, now: Date = new Date()): string {
  const d = new Date(ts);
  const day = isoDay(0, d);
  if (day === isoDay(0, now)) return 'Today';
  if (day === isoDay(-1, now)) return 'Yesterday';
  const base = `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

export function clip(text: string, n: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  // an emoji somebody made counts as one letter, and is never cut in half
  const letters = t.match(/:[^\s:~]{1,24}~[a-z0-9]{6}:|[^]/gu) ?? [];
  return letters.length > n
    ? letters
        .slice(0, n - 1)
        .join('')
        .trim() + '…'
    : t;
}

/** 12 → "0:12" */
export function clock(secs: number): string {
  return `${Math.floor(secs / 60)}:${pad(Math.round(secs % 60))}`;
}
