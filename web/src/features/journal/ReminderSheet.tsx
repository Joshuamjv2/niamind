import { useState } from 'react';
import { Button, Chip, Sheet } from '@/ui';
import type { Reminder } from '@/data/journal/book';
import { draftToRem, isoDay, remDraftOf, remSummary, type RemMode } from './dates';

const MODES: [RemMode, string][] = [
  ['none', 'No reminder'],
  ['today', 'Today'],
  ['tomorrow', 'Tomorrow'],
  ['pick', 'Pick a date'],
  ['daily', 'Every day'],
];
const TIMES = [
  ['08:00', 'Morning', '8 am'],
  ['13:00', 'Afternoon', '1 pm'],
  ['19:00', 'Evening', '7 pm'],
  ['21:00', 'Night', '9 pm'],
] as const;

type Props = { open: boolean; subject: string; value: Reminder; onSave: (rem: Reminder) => void; onClose: () => void };

/** One sheet for a new to-do and for existing ones: when, and what time. */
export function ReminderSheet({ open, subject, value, onSave, onClose }: Props) {
  return (
    <Sheet open={open} onClose={onClose} title="Remind me">
      <Form subject={subject} value={value} onSave={onSave} />
    </Sheet>
  );
}

function Form({ subject, value, onSave }: Pick<Props, 'subject' | 'value' | 'onSave'>) {
  const [d, setD] = useState(() => remDraftOf(value));
  const rem = draftToRem(d);
  return (
    <div>
      <p className="nm-muted m-0 truncate text-sm">{subject}</p>
      <p className="nm-muted mb-1.5 mt-2.5 text-[13px] font-bold">When</p>
      <div className="flex flex-wrap gap-2">
        {MODES.map(([mode, label]) => (
          <Chip
            key={mode}
            pressed={d.mode === mode}
            className="min-h-11 text-[15px]"
            onClick={() =>
              setD({ ...d, mode, date: mode === 'today' ? isoDay(0) : mode === 'tomorrow' ? isoDay(1) : d.date })
            }
          >
            {label}
          </Chip>
        ))}
      </div>
      {d.mode === 'pick' ? (
        <input
          className="nm-field mt-3"
          type="date"
          aria-label="Pick a date"
          min={isoDay(0)}
          value={d.date}
          onChange={(e) => e.target.value && setD({ ...d, date: e.target.value })}
        />
      ) : null}
      {d.mode !== 'none' ? (
        <>
          <p className="nm-muted mb-1.5 mt-3.5 text-[13px] font-bold">What time</p>
          <div className="grid grid-cols-4 gap-2">
            {TIMES.map(([t, label, sub]) => (
              <button
                key={t}
                type="button"
                aria-pressed={d.time === t}
                onClick={() => setD({ ...d, time: t })}
                className={[
                  'flex min-h-14 flex-col items-center justify-center rounded-[14px] border-[1.5px] border-ink p-1 text-ink',
                  d.time === t ? 'bg-mustard' : 'bg-paper',
                ].join(' ')}
              >
                <span className="text-sm font-bold">{label}</span>
                <span className="text-xs opacity-75">{sub}</span>
              </button>
            ))}
          </div>
          <label className="mt-2.5 flex items-center justify-between gap-3 text-sm font-bold">
            Or pick the time
            <input
              className="nm-field !w-auto min-w-[140px]"
              type="time"
              aria-label="Time of day"
              value={d.time}
              onChange={(e) => e.target.value && setD({ ...d, time: e.target.value })}
            />
          </label>
        </>
      ) : null}
      <p className="m-0 mt-3.5 text-[15px] leading-snug">{remSummary(rem)}</p>
      <Button className="mt-3.5 w-full" onClick={() => onSave(rem)}>
        Save
      </Button>
    </div>
  );
}
