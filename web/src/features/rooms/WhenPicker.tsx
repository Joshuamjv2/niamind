import { Chip } from '@/ui';

const pad = (n: number) => String(n).padStart(2, '0');

/** A day (0 is today) and a time on a clock, kept apart so either can change. */
export type When = { day: number; time: string };

/** An hour from now, on the next half hour. */
export function soonest(now = new Date()): When {
  const d = new Date(now.getTime() + 60 * 60_000);
  d.setMinutes(d.getMinutes() > 30 ? 60 : d.getMinutes() > 0 ? 30 : 0, 0, 0);
  return toWhen(d.getTime(), now);
}
export function toWhen(ms: number, now = new Date()): When {
  const d = new Date(ms);
  const day = Array.from({ length: 8 }, (_, i) => i).find((i) => dayOf(i, now).toDateString() === d.toDateString());
  return { day: day ?? 0, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
}
function dayOf(i: number, now = new Date()) {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
}
/** The moment it stands for, or null: no time typed, or one that has gone by. */
export function whenMs({ day, time }: When, now = new Date()): number | null {
  const [h, m] = time.split(':').map(Number);
  if (h === undefined || m === undefined || Number.isNaN(h + m)) return null;
  const at = dayOf(day, now).setHours(h, m, 0, 0);
  return at > now.getTime() + 60_000 ? at : null;
}

/** The next seven days, and a time. */
export function WhenPicker({ value, onChange }: { value: When; onChange: (w: When) => void }) {
  return (
    <div className="rounded-[18px] border-[1.5px] border-ink bg-paper p-3 text-ink">
      <div
        role="group"
        aria-label="Which day"
        className="nm-scroll -mx-3 flex gap-2 overflow-x-auto px-3 pb-1"
        style={{ scrollPaddingInline: 12 }}
      >
        {Array.from({ length: 7 }, (_, i) => (
          <Chip
            key={i}
            pressed={value.day === i}
            className="min-h-11 text-[15px]"
            onClick={() => onChange({ ...value, day: i })}
          >
            {i === 0
              ? 'Today'
              : i === 1
                ? 'Tomorrow'
                : `${dayOf(i).toLocaleDateString('en', { weekday: 'short' })} ${dayOf(i).getDate()}`}
          </Chip>
        ))}
      </div>
      <label className="mt-2.5 flex items-center gap-3 text-[15px] font-bold">
        <span className="flex-none">Starts at</span>
        <input
          type="time"
          required
          className="nm-field min-w-0 flex-1"
          value={value.time}
          onChange={(e) => onChange({ ...value, time: e.target.value })}
        />
      </label>
      {value.time && whenMs(value) === null ? (
        <p role="alert" className="m-0 mt-2 text-sm font-bold text-rust-deep">
          That time has passed
        </p>
      ) : null}
    </div>
  );
}
