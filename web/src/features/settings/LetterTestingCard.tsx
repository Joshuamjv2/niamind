import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api as call } from '@/data/http/client';
import { qk } from '@/data/api';
import { env } from '@/lib/env';
import { Button, Chip, useToast } from '@/ui';

type Mode = 'post' | 'minutes' | 'now';
type Knobs = { mode: Mode; post_times: string[]; delay_minutes: number; stamps_per_week: number };

const MODES: { id: Mode; label: string }[] = [
  { id: 'post', label: 'At the post' },
  { id: 'minutes', label: 'After a few minutes' },
  { id: 'now', label: 'Straight away' },
];

/**
 * For trying letters out: when they arrive, the post times, and stamps. Only shows when the API is in development
 * (it answers 404 in production), and never in the sample-data mode.
 */
export function LetterTestingCard() {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const { data } = useQuery({
    queryKey: ['dev', 'letters'],
    queryFn: () => call<Knobs>('/v1/dev/letters'),
    enabled: !env.mockData,
    retry: false,
  });
  const [k, setK] = useState<Knobs | null>(null);
  const [times, setTimes] = useState('');
  useEffect(() => {
    if (data) {
      setK(data);
      setTimes(data.post_times.join(', '));
    }
  }, [data]);

  const save = useMutation({
    mutationFn: (body: Knobs) => call<Knobs>('/v1/dev/letters', { method: 'PUT', body }),
    onSuccess: (next) => {
      qc.setQueryData(['dev', 'letters'], next);
      void qc.invalidateQueries({ queryKey: qk.stamps });
      say('Saved. New letters use it until the API restarts.');
    },
    onError: () => say('Times look like 08:00 or 17:30, separated by commas.'),
  });
  const deliver = useMutation({
    mutationFn: () => call<{ delivered: number }>('/v1/dev/letters/deliver', { method: 'POST' }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: qk.letters });
      say(
        r.delivered === 0
          ? 'Nothing was on its way.'
          : r.delivered === 1
            ? '1 letter arrived.'
            : `${r.delivered} letters arrived.`,
      );
    },
  });

  if (!k) return null;
  const set = (p: Partial<Knobs>) => setK({ ...k, ...p });
  return (
    <section
      aria-labelledby="letters-test-title"
      className="mt-5 rounded-[22px] border-[1.5px] border-dashed border-ink/50 bg-paper p-4"
    >
      <h2 id="letters-test-title" className="m-0 font-display text-[20px] font-bold tracking-tight">
        Letters, for testing
      </h2>
      <p className="nm-muted m-0 mt-1 text-sm">
        Only while the API runs in development. Changes last until it restarts.
      </p>

      <fieldset className="m-0 mt-4 border-0 p-0">
        <legend className="mb-2 p-0 font-bold">When letters arrive</legend>
        <div className="flex flex-wrap gap-2">
          {MODES.map((m) => (
            <Chip
              key={m.id}
              pressed={k.mode === m.id}
              className="min-h-11 text-[15px]"
              onClick={() => set({ mode: m.id })}
            >
              {m.label}
            </Chip>
          ))}
        </div>
      </fieldset>

      {k.mode === 'post' ? (
        <label className="mt-3 block">
          <span className="mb-1 block text-sm font-bold">Post times (the reader’s time)</span>
          <input
            className="nm-field"
            value={times}
            onChange={(e) => setTimes(e.target.value)}
            placeholder="08:00, 17:00"
          />
        </label>
      ) : null}
      {k.mode === 'minutes' ? (
        <label className="mt-3 block">
          <span className="mb-1 block text-sm font-bold">Minutes after sealing</span>
          <input
            className="nm-field"
            type="number"
            min={1}
            max={1440}
            value={k.delay_minutes}
            onChange={(e) => set({ delay_minutes: Number(e.target.value) || 1 })}
          />
        </label>
      ) : null}
      <label className="mt-3 block">
        <span className="mb-1 block text-sm font-bold">Stamps a week</span>
        <input
          className="nm-field"
          type="number"
          min={1}
          max={500}
          value={k.stamps_per_week}
          onChange={(e) => set({ stamps_per_week: Number(e.target.value) || 1 })}
        />
      </label>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          disabled={save.isPending}
          onClick={() =>
            save.mutate({
              ...k,
              post_times: times
                .split(',')
                .map((t) => t.trim())
                .filter(Boolean),
            })
          }
        >
          Save
        </Button>
        <Button variant="secondary" disabled={deliver.isPending} onClick={() => deliver.mutate()}>
          Deliver everything on its way
        </Button>
      </div>
    </section>
  );
}
