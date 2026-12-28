const DAY = 86_400_000;
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** "9 pm", "9:30 pm"; when it's not today, "tomorrow 9 pm" or "Sat 9 pm"; a week or more away, "Sat 9 Jan 9 pm". */
export function clock(iso: string | number, now = new Date()): string {
  const d = new Date(iso);
  const h = d.getHours() % 12 || 12;
  const t = `${h}${d.getMinutes() ? ':' + String(d.getMinutes()).padStart(2, '0') : ''} ${d.getHours() < 12 ? 'am' : 'pm'}`;
  const days = Math.round((midnight(d) - midnight(now)) / DAY);
  if (days === 0) return t;
  if (days >= 7)
    return `${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '')} ${t}`;
  return `${days === 1 ? 'tomorrow' : d.toLocaleDateString('en', { weekday: 'short' })} ${t}`;
}
