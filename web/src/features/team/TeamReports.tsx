import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { adminApi, type ReportAction, type ReportGroup } from '@/data/api/admin';
import { ago } from '@/data/api/http';
import { DidNotLoad, EmptyPage, useToast, Waiting } from '@/ui';
import { DeleteAccount } from './TeamPeople';
import { TeamHandled } from './TeamHandled';
import { Emojied } from '@/features/emoji/Emojied';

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

/** What people reported, danger first, and who reported it (so the team can reach out). Only the team sees this. */
export function TeamReports() {
  const reports = useQuery({
    queryKey: ['admin', 'reports'],
    queryFn: adminApi.reports,
    refetchInterval: 60_000,
  });
  const groups = reports.data ?? [];
  return (
    <section aria-label="Reports">
      {reports.isPending ? (
        <Waiting as="cards" n={2} />
      ) : reports.isError && !reports.data ? (
        <DidNotLoad error={reports.error} again={reports.refetch} className="" />
      ) : groups.length ? (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {groups.map((g) => (
            <ReportRow key={`${g.kind}:${g.id}`} g={g} />
          ))}
        </ul>
      ) : (
        <EmptyPage art="quiet" line="Nothing reported" />
      )}
      <TeamHandled />
    </section>
  );
}

function ReportRow({ g }: { g: ReportGroup }) {
  const qc = useQueryClient();
  const say = useToast((x) => x.say);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const who = g.person?.name ?? 'Someone who left';
  const act = async (action: ReportAction, done: string) => {
    setBusy(true);
    try {
      await adminApi.actOnReport(g, action);
      await qc.invalidateQueries({ queryKey: ['admin', 'reports'] });
      say(done);
    } catch {
      say('That did not work. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="rounded-[20px] border-[1.5px] border-ink bg-paper p-3.5">
      <p className="m-0 flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
        {g.from_keeper ? (
          <span className="rounded-full border-[1.5px] border-ink bg-mustard px-2 py-0.5 text-[12px] font-extrabold text-ink">
            From a keeper
          </span>
        ) : null}
        {g.reasons.map((r) => (
          <span
            key={r}
            className={[
              'rounded-full border-[1.5px] border-ink px-2 py-0.5 text-[12px] font-extrabold text-ink',
              r.startsWith('Someone may') ? 'bg-peach' : 'bg-lavender',
            ].join(' ')}
          >
            {r}
          </span>
        ))}
        <span>
          · {g.count === 1 ? '1 report' : `${g.count} reports`} · {ago(g.first_at)}
          {g.held ? ' · hidden' : ''}
        </span>
      </p>
      <p className="m-0 mt-2 text-[15px]">
        {KIND[g.kind]} by <b>{who}</b>
        {g.place ? <span className="text-muted"> · {g.place}</span> : null}
      </p>
      {g.kind !== 'person' ? (
        <p className="m-0 mt-2 whitespace-pre-wrap rounded-2xl bg-sand px-3.5 py-2.5 text-[15px] [overflow-wrap:anywhere]">
          <Emojied text={g.excerpt} still />
        </p>
      ) : null}
      {g.notes.map((n, i) => (
        <p key={i} className="m-0 mt-1.5 text-[14px] italic text-muted">
          “{n}”
        </p>
      ))}
      {g.reporters?.length ? (
        <p className="m-0 mt-2 text-[13px] text-muted">
          Reported by {g.reporters.map((r) => `${r.name} (${r.handle})`).join(', ')}
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        {g.danger ? (
          <button
            type="button"
            className={pill}
            disabled={busy}
            onClick={() => void act('reach-out', `A note is on its way to ${who}.`)}
          >
            Reach out
          </button>
        ) : null}
        {g.kind !== 'person' ? (
          <button
            type="button"
            className={pill + ' !text-rust-deep'}
            disabled={busy}
            onClick={() => void act('remove', 'Removed.')}
          >
            Remove
          </button>
        ) : null}
        <button
          type="button"
          className={pill}
          disabled={busy}
          onClick={() => void act('keep', g.held ? 'Put back.' : 'Dismissed.')}
        >
          {g.held ? 'Put back' : 'Dismiss'}
        </button>
        {g.person ? (
          // suspending signs them out everywhere: one more tap to be sure
          <button
            type="button"
            className={pill + (sure ? ' !bg-rust-deep !text-paper' : '')}
            disabled={busy}
            onClick={() => (sure ? void act('suspend', `${who} is suspended.`) : setSure(true))}
          >
            {sure ? `Yes, suspend ${who}` : `Suspend ${who}`}
          </button>
        ) : null}
        {g.person ? <DeleteAccount person={g.person} className="" /> : null}
      </div>
    </li>
  );
}

/**
 * For a space's keepers, inside its Edit sheet: reported posts and comments in this space. No danger reports
 * (those go to the team) and never who reported. Shows nothing for anyone who isn't a keeper.
 */
export function SpaceReports({ slug }: { slug: string }) {
  const qc = useQueryClient();
  const say = useToast((x) => x.say);
  const key = ['space-reports', slug];
  const { data: groups = [] } = useQuery({ queryKey: key, queryFn: () => adminApi.spaceReports(slug), retry: false });
  const [busy, setBusy] = useState<string | null>(null);
  if (!groups.length) return null;
  const act = async (g: ReportGroup, action: 'remove' | 'keep') => {
    setBusy(g.id);
    try {
      await adminApi.actOnSpaceReport(slug, g, action);
      await qc.invalidateQueries({ queryKey: key });
      void qc.invalidateQueries({ queryKey: ['feed'] });
      say(action === 'remove' ? 'Removed.' : 'Left up.');
    } catch {
      say('That did not work. Try again.');
    } finally {
      setBusy(null);
    }
  };
  return (
    <section aria-labelledby="space-reports" className="mt-6 border-t border-line pt-4">
      <h3 id="space-reports" className="m-0 text-[15px] font-bold">
        Reports · {groups.length}
      </h3>
      <ul className="m-0 mt-2 flex list-none flex-col gap-3 p-0">
        {groups.map((g) => (
          <li key={`${g.kind}:${g.id}`} className="rounded-2xl border-[1.5px] border-line p-3">
            <p className="m-0 text-[13px] text-muted">
              {g.reasons.join(' · ')} · {g.count === 1 ? '1 report' : `${g.count} reports`}
            </p>
            <p className="m-0 mt-1 text-[14px]">
              {KIND[g.kind]} by <b>{g.person?.name ?? 'Someone who left'}</b>
            </p>
            <p className="m-0 mt-1.5 whitespace-pre-wrap rounded-xl bg-sand px-3 py-2 text-[15px] [overflow-wrap:anywhere]">
              <Emojied text={g.excerpt} still />
            </p>
            {g.notes.map((n, i) => (
              <p key={i} className="m-0 mt-1 text-[14px] italic text-muted">
                “{n}”
              </p>
            ))}
            <div className="mt-2.5 flex flex-wrap gap-2">
              <button
                type="button"
                className={pill + ' !text-rust-deep'}
                disabled={busy === g.id}
                onClick={() => void act(g, 'remove')}
              >
                Remove
              </button>
              <button type="button" className={pill} disabled={busy === g.id} onClick={() => void act(g, 'keep')}>
                Leave it up
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
