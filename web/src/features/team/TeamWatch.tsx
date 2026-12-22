import { useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminApi, type Problem, type TeamAction } from '@/data/api/admin';
import { ago } from '@/data/api/http';
import { describeError } from '@/features/auth/messages';
import { useToast } from '@/ui';

const problemsKey = ['admin', 'problems'] as const;
const logKey = ['admin', 'log', 'pages'] as const;
const row = 'border-b border-dashed border-line py-3 last:border-b-0';
const pill =
  'inline-flex min-h-11 flex-none items-center rounded-full border-[1.5px] border-ink bg-paper px-3.5 text-sm font-bold text-ink disabled:opacity-60';

/** What broke, until somebody has fixed it. */
export function TeamProblems() {
  const problems = useQuery({ queryKey: problemsKey, queryFn: adminApi.problems });
  if (problems.isPending) return <p className="text-muted">One moment…</p>;
  if (problems.isError)
    return (
      <p role="alert" className="font-bold text-rust-deep">
        {describeError(problems.error)}
      </p>
    );
  return (
    <div>
      <ul className="m-0 list-none p-0">
        {problems.data.to_look_at.map((p) => (
          <ProblemRow key={p.id} p={p} />
        ))}
      </ul>
      {!problems.data.to_look_at.length ? <p className="m-0 mt-2 text-muted">Nothing to look at.</p> : null}
      {problems.data.fixed.length ? (
        <>
          <h3 className="nm-heading m-0 mt-5">Fixed</h3>
          <ul className="m-0 list-none p-0">
            {problems.data.fixed.map((p) => (
              <li key={p.id} className={row}>
                <span className="block font-bold leading-snug">{p.title}</span>
                <span className="block text-sm text-muted">
                  {p.by ? `Fixed by ${p.by} · ` : ''}
                  {ago(p.at)}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

/** Who on the team did what, by day. */
export function TeamLog() {
  const log = useInfiniteQuery({
    queryKey: logKey,
    queryFn: ({ pageParam }) => adminApi.log(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.more ? last.actions.at(-1)?.id : undefined),
  });
  const actions = log.data?.pages.flatMap((p) => p.actions) ?? [];
  if (log.isPending) return <p className="text-muted">One moment…</p>;
  if (log.isError)
    return (
      <p role="alert" className="font-bold text-rust-deep">
        {describeError(log.error)}
      </p>
    );
  return (
    <div>
      {byDay(actions).map(([day, list]) => (
        <section key={day} aria-label={day}>
          <h3 className="nm-heading m-0 mt-3">{day}</h3>
          <ul className="m-0 list-none p-0">
            {list.map((a) => (
              <li key={a.id} className={row}>
                <span className="block leading-snug [overflow-wrap:anywhere]">
                  <b>{a.by}</b> {a.did}
                </span>
                <span className="block text-sm text-muted">{[a.place, clock(a.at)].filter(Boolean).join(' · ')}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {log.data && !actions.length ? <p className="m-0 mt-2 text-muted">Nothing yet.</p> : null}
      {log.hasNextPage ? (
        <button
          type="button"
          disabled={log.isFetchingNextPage}
          onClick={() => void log.fetchNextPage()}
          className={`${pill} mt-3`}
        >
          Earlier
        </button>
      ) : null}
    </div>
  );
}

function ProblemRow({ p }: { p: Problem }) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const [busy, setBusy] = useState(false);
  const fix = async () => {
    setBusy(true);
    try {
      await adminApi.fixed(p.id);
    } catch (e) {
      say(describeError(e));
    } finally {
      await qc.invalidateQueries({ queryKey: problemsKey });
      setBusy(false);
    }
  };
  return (
    <li className={row}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="m-0 font-bold leading-snug">{p.title}</p>
          <p className="m-0 mt-0.5 text-sm text-muted">
            {[p.source === 'app' ? 'App' : 'Server', p.place].filter(Boolean).join(' · ')}
          </p>
          <p className="m-0 text-sm text-muted">
            {p.times === 1 ? 'Once' : `${p.times} times`} · last {ago(p.last_at).toLowerCase()}
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void fix()}
          aria-label={`Fixed: ${p.title}`}
          className={pill}
        >
          Fixed
        </button>
      </div>
      {p.detail ? (
        <details className="mt-1">
          <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-bold underline">
            Details
          </summary>
          <pre className="m-0 max-h-60 select-text overflow-auto whitespace-pre-wrap rounded-xl border-[1.5px] border-line bg-cream p-3 text-[13px] leading-snug [overflow-wrap:anywhere]">
            {p.detail}
          </pre>
        </details>
      ) : null}
    </li>
  );
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

function byDay(actions: TeamAction[]): [string, TeamAction[]][] {
  const midnight = (d: Date) => new Date(d).setHours(0, 0, 0, 0);
  const name = (iso: string) => {
    const days = Math.round((midnight(new Date()) - midnight(new Date(iso))) / 86_400_000);
    if (days <= 0) return 'Today';
    return days === 1
      ? 'Yesterday'
      : new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  };
  const days = new Map<string, TeamAction[]>();
  for (const a of actions) days.set(name(a.at), [...(days.get(name(a.at)) ?? []), a]);
  return [...days];
}
