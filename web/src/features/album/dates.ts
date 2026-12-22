const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** "2026-12-15" from a time, in this device's own day (not UTC). */
export function dayOf(t: number | Date = Date.now()): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const parts = (day: string) => day.split('-').map(Number) as [number, number, number];
const asDate = (day: string) => {
  const [y, m, d] = parts(day);
  return new Date(y, m - 1, d, 12);
};

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Tue 15 Dec 2026" */
export function dayLabel(day: string): string {
  const d = asDate(day);
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]!.slice(0, 3)} ${d.getFullYear()}`;
}

/** "December 2026": the heading over a month of photos */
export function monthLabel(day: string): string {
  const [y, m] = parts(day);
  return `${MONTHS[m - 1]} ${y}`;
}

/** Photos grouped by month, in the order given (newest first). */
export function byMonth<T extends { takenOn: string }>(items: T[]): { title: string; items: T[] }[] {
  const out: { title: string; items: T[] }[] = [];
  for (const it of items) {
    const title = monthLabel(it.takenOn);
    const last = out[out.length - 1];
    if (last && last.title === title) last.items.push(it);
    else out.push({ title, items: [it] });
  }
  return out;
}

/** The newest photo from this day in an earlier year, and how many years ago. */
export function onThisDay<T extends { takenOn: string }>(
  items: T[],
  today = dayOf(),
): { item: T; years: number } | null {
  const [ty, tm, td] = parts(today);
  let best: { item: T; years: number } | null = null;
  for (const it of items) {
    const [y, m, d] = parts(it.takenOn);
    if (m === tm && d === td && y < ty && (!best || ty - y < best.years)) best = { item: it, years: ty - y };
  }
  return best;
}

/** "from March", "from March last year", "from March 2023" */
export function fromWhen(day: string, today = dayOf()): string {
  const [y, m] = parts(day);
  const [ty] = parts(today);
  const month = MONTHS[m - 1];
  return y === ty ? `from ${month}` : y === ty - 1 ? `from ${month} last year` : `from ${month} ${y}`;
}
