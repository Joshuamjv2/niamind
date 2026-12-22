import { useEffect, useState } from 'react';
import { ROOM_ADD_TIME_MS } from '@/data/api';

/** The time now, ticking every `every` ms (half a minute by default): enough for "ends in 7 min". */
export function useNow(every = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(t);
  }, [every]);
  return now;
}

const clock = (t: number) =>
  new Date(t).toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' }).toLowerCase().replace(' ', ' ');

/** "ends in 7 min", "ends in 1 hr 20 min", "ends at 9:40 pm" (over 2 hours away), "ending now" */
export function endsLabel(endsAt: number, now = Date.now()): string {
  const mins = Math.ceil((endsAt - now) / 60_000);
  if (mins <= 0) return 'ending now';
  if (mins < 60) return `ends in ${mins} min`;
  if (mins <= 120) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `ends in ${h} hr${m ? ` ${m} min` : ''}`;
  }
  return `ends at ${clock(endsAt)}`;
}

/** Its last 10 minutes: anyone inside may add more time. */
export const inLastMinutes = (endsAt: number | undefined, now = Date.now()) =>
  endsAt !== undefined && endsAt - now <= ROOM_ADD_TIME_MS && endsAt > now - 60_000;

export const lengthLabel = (m: number) => (m < 60 ? `${m} min` : m === 60 ? '1 hour' : `${m / 60} hours`);
