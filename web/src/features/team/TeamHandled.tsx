import { useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { adminApi, type Removal, type ReportGroup } from '@/data/api/admin';
import { ago } from '@/data/api/http';
import { useToast } from '@/ui';

const pill = 'min-h-10 rounded-full border-[1.5px] border-ink bg-paper px-3.5 text-sm font-bold text-ink disabled:opacity-50';
const KIND: Record<ReportGroup['kind'], string> = { post: 'Post', comment: 'Comment', message: 'Room message', letter: 'Letter', person: 'Person' };
const DECIDED: Record<NonNullable<ReportGroup['status']>, string> = { removed: 'Removed', kept: 'Nothing wrong', suspended: 'Suspended', reached: 'Reached out' };
const FIRST = 8;

type Row = { key: string; at: string; node: ReactNode };

/** What the team decided in the last 60 days, newest first. Anything that can still be undone has its button. */
export function TeamHandled() {
  const qc = useQueryClient();
  const say = useToast((x) => x.say);
  const { data: reports = [] } = useQuery({ queryKey: ['admin', 'reports', 'handled'], queryFn: adminApi.handled });
  const { data: removals = [] } = useQuery({ queryKey: ['admin', 'removals', 'decided'], queryFn: adminApi.decidedRemovals });
  const [busy, setBusy] = useState<string | null>(null);
  const [all, setAll] = useState(false);

  const act = async (key: string, run: () => Promise<unknown>, done: string) => {
    setBusy(key);
    try {
      await run();
      await Promise.all([qc.invalidateQueries({ queryKey: ['admin', 'reports'] }), qc.invalidateQueries({ queryKey: ['admin', 'removals'] })]);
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
              <span className="rounded-full border-[1.5px] border-ink bg-paper px-2 py-0.5 text-[12px] font-extrabold text-ink">{g.status ? DECIDED[g.status] : ''}</span>
              {KIND[g.kind]} · {who} · {g.handled_at ? ago(g.handled_at) : ''}
            </p>
            {g.excerpt && g.kind !== 'person' ? <p className="m-0 mt-2 line-clamp-2 text-[15px] [overflow-wrap:anywhere]">{g.excerpt}</p> : null}
            {g.undo ? (
              <button
                type="button"
                className={`${pill} mt-3`}
                disabled={busy === key}
                onClick={() =>
                  void act(key, () => adminApi.undo(g, g.undo!), g.undo === 'put_back' ? `It’s back up.` : `${who} can sign in again.`)
                }
              >
                {g.undo === 'put_back' ? 'Put it back' : 'Lift suspension'}
              </button>
            ) : null}
          </>
        ),
      };
    }),
    ...removals.map((r: Removal): Row => {
      const key = `removal:${r.space}:${r.person.id}`;
      return {
        key,
        at: r.decided_at ?? r.removed_at,
        node: (
          <>
            <p className="m-0 flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
              <span className="rounded-full border-[1.5px] border-ink bg-paper px-2 py-0.5 text-[12px] font-extrabold text-ink">Kept out</span>
              {r.person.name} · {r.space_title} · {r.decided_at ? ago(r.decided_at) : ''}
            </p>
            <button type="button" className={`${pill} mt-3`} disabled={busy === key} onClick={() => void act(key, () => adminApi.decideRemoval(r, 'undo'), `${r.person.name} can join ${r.space_title} again.`)}>
              Let them back
            </button>
          </>
        ),
      };
    }),
  ].sort((a, b) => b.at.localeCompare(a.at));

  if (!rows.length) return null;
  const shown = all ? rows : rows.slice(0, FIRST);
  return (
    <section aria-labelledby="team-handled">
      <h3 id="team-handled" className="nm-heading mb-0 mt-6">Handled</h3>
      <ul className="m-0 mt-3 flex list-none flex-col gap-3 p-0">
        {shown.map((r) => (
          <li key={r.key} className="rounded-[20px] border-[1.5px] border-line bg-paper p-3.5">{r.node}</li>
        ))}
      </ul>
      {rows.length > FIRST && !all ? (
        <button type="button" className="mt-3 min-h-10 bg-transparent p-0 text-sm font-bold text-ink underline" onClick={() => setAll(true)}>
          Show all {rows.length}
        </button>
      ) : null}
    </section>
  );
}
