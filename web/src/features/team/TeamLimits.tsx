import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { adminApi, type AppLimit } from '@/data/api/admin';
import { describeError } from '@/features/auth/messages';
import { Button, DidNotLoad, useToast, Waiting } from '@/ui';

/**
 * Photo limits: how many a day, per post, per space and per album. Or, for `spaces`, how many people a new one needs
 * before it opens. They apply as soon as they are saved.
 */
export function TeamLimits({ spaces = false }: { spaces?: boolean }) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const limits = useQuery({ queryKey: ['admin', 'limits'], queryFn: adminApi.limits });
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = (limits.data ?? []).filter((l) => (l.key === 'space_people') === spaces);
  const valueOf = (l: AppLimit) => draft[l.key] ?? String(l.value);
  const changed = list.filter((l) => valueOf(l) !== String(l.value));
  const bad = list.find((l) => {
    const n = Number(valueOf(l));
    return !Number.isInteger(n) || n < l.min || n > l.max;
  });

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (bad) return setError(`${bad.label}: pick a number from ${bad.min} to ${bad.max}.`);
    setBusy(true);
    setError(null);
    try {
      const fresh = await adminApi.setLimits(Object.fromEntries(changed.map((l) => [l.key, Number(valueOf(l))])));
      qc.setQueryData(['admin', 'limits'], fresh);
      void qc.invalidateQueries({ queryKey: ['media', 'limits'] });
      setDraft({});
      say('Saved. It applies straight away.');
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label={spaces ? 'People a new space needs' : 'Photo limits'}
      className="mt-3 rounded-[20px] border-[1.5px] border-ink bg-paper p-3.5"
    >
      {limits.isPending ? <Waiting as="list" /> : null}
      {limits.isError ? <DidNotLoad error={limits.error} again={limits.refetch} className="mt-1" /> : null}
      <form noValidate onSubmit={(e) => void save(e)}>
        <ul className="m-0 mt-2 flex list-none flex-col gap-3 p-0">
          {list.map((l) => (
            <li key={l.key}>
              <label className="flex items-center gap-3">
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-bold">{l.label}</span>
                  <span className="block text-[13px] text-muted">
                    {l.hint ? `${l.hint} ` : ''}From {l.min} to {l.max}
                    {l.value !== l.default ? `. Usually ${l.default}.` : '.'}
                  </span>
                </span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={l.min}
                  max={l.max}
                  step={1}
                  value={valueOf(l)}
                  onChange={(e) => setDraft((d) => ({ ...d, [l.key]: e.target.value }))}
                  className="nm-field !min-h-11 !w-24 flex-none !py-2 text-right"
                />
              </label>
            </li>
          ))}
        </ul>
        {list.length ? (
          <div className="mt-4 flex gap-2.5">
            <Button type="submit" disabled={busy || !changed.length}>
              {spaces ? 'Save' : 'Save limits'}
            </Button>
            {changed.length ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setDraft({});
                  setError(null);
                }}
              >
                Undo
              </Button>
            ) : null}
          </div>
        ) : null}
      </form>
      {error ? (
        <p role="alert" className="m-0 mt-2 text-sm font-bold text-rust-deep">
          {error}
        </p>
      ) : null}
    </section>
  );
}
