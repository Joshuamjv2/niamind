import { useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { adminApi, type ReportGroup } from '@/data/api/admin';
import { ago } from '@/data/api/http';
import { useToast } from '@/ui';
import { Reported, WipeButton } from './Reported';

const pill =
  'min-h-10 rounded-full border-[1.5px] border-ink bg-paper px-3.5 text-sm font-bold text-ink disabled:opacity-50';
const KIND: Record<ReportGroup['kind'], string> = {
  post: 'Post',
  comment: 'Comment',
  message: 'Room message',
  letter: 'Letter',
  person: 'Person',
  emoji: 'Emoji',
};
const DECIDED: Record<NonNullable<ReportGroup['status']>, string> = {
  removed: 'Removed',
  kept: 'Nothing wrong',
  suspended: 'Suspended',
  reached: 'Reached out',
};
const FIRST = 8;

type Row = { key: string; at: string; node: ReactNode };

/** What the team decided in the last 60 days, newest first. Anything that can still be undone has its button. */
export function TeamHandled() {
  const qc = useQueryClient();
  const say = useToast((x) => x.say);
  const { data: reports = [] } = useQuery({ queryKey: ['admin', 'reports', 'handled'], queryFn: adminApi.handled });
  const [busy, setBusy] = useState<string | null>(null);
  const [all, setAll] = useState(false);

  const act = async (key: string, run: () => Promise<unknown>, done: string) => {
    setBusy(key);
    try {
      await run();
      await qc.invalidateQueries({ queryKey: ['admin', 'reports'] });
      say(done);
    } catch {
      say('That did not work. Try again.');
    } finally {
      setBusy(null);
    }
  };

  const rows: Row[] = [
    ...reports.map((g): Row => {
      const key = `${g.kind}:${g.id}`;
      const who = g.person?.name ?? 'Someone who left';
      return {
        key,
        at: g.handled_at ?? g.first_at,
        node: (
          <>
            <p className="m-0 flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
              <span className="rounded-full border-[1.5px] border-ink bg-paper px-2 py-0.5 text-[12px] font-extrabold text-ink">
                {g.status ? DECIDED[g.status] : ''}
              </span>
              {KIND[g.kind]} · {who} · {g.handled_at ? ago(g.handled_at) : ''}
            </p>
            <Reported g={g} short />
            <div className="mt-3 flex flex-wrap gap-2 empty:hidden">
              {g.undo ? (
                <button
                  type="button"
                  className={pill}
                  disabled={busy === key}
                  onClick={() =>
                    void act(
                      key,
                      () => adminApi.undo(g, g.undo!),
                      g.undo === 'put_back' ? `It’s back up.` : `${who} can sign in again.`,
                    )
                  }
                >
                  {g.undo === 'put_back' ? 'Put it back' : 'Lift suspension'}
                </button>
              ) : null}
              <WipeButton
                g={g}
                className={pill}
                disabled={busy === key}
                onWipe={() => void act(key, () => adminApi.wipeReported(g), 'Deleted for good.')}
              />
            </div>
          </>
        ),
      };
    }),
  ].sort((a, b) => b.at.localeCompare(a.at));

  if (!rows.length) return null;
  const shown = all ? rows : rows.slice(0, FIRST);
  return (
    <section aria-labelledby="team-handled">
      <h3 id="team-handled" className="nm-heading mb-0 mt-6">
        Handled
      </h3>
      <ul className="m-0 mt-3 flex list-none flex-col gap-3 p-0">
        {shown.map((r) => (
          <li key={r.key} className="rounded-[20px] border-[1.5px] border-line bg-paper p-3.5">
            {r.node}
          </li>
        ))}
      </ul>
      {rows.length > FIRST && !all ? (
        <button
          type="button"
          className="mt-3 min-h-10 bg-transparent p-0 text-sm font-bold text-ink underline"
          onClick={() => setAll(true)}
        >
          Show all {rows.length}
        </button>
      ) : null}
    </section>
  );
}
