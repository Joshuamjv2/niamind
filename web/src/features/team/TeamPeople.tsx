import { useDeferredValue, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { adminApi, type AccountInfo } from '@/data/api/admin';
import { describeError } from '@/features/auth/messages';
import { spaceError } from '@/features/spaces/messages';
import { Avatar, TypeToConfirm, useToast } from '@/ui';

const pill =
  'inline-flex min-h-11 items-center rounded-full border-[1.5px] border-ink bg-paper px-4 text-[15px] font-bold text-ink no-underline disabled:opacity-50';
const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;

/** Find someone by name or handle: how they're doing here, and what can be done. */
export function TeamPeople() {
  const [q, setQ] = useState('');
  const asked = useDeferredValue(q.trim());
  const found = useQuery({
    queryKey: ['admin', 'people', asked],
    queryFn: () => adminApi.findPeople(asked),
    enabled: asked.replace(/^@/, '').length >= 2,
    placeholderData: (was) => was,
  });
  const list = asked.replace(/^@/, '').length >= 2 ? (found.data ?? []) : [];
  return (
    <div>
      <input
        className="nm-field w-full"
        type="search"
        aria-label="Find someone"
        placeholder="Name or @handle"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        maxLength={40}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {found.isError ? (
        <p role="alert" className="m-0 mt-4 font-bold text-rust-deep">
          {describeError(found.error)}
        </p>
      ) : null}
      {found.isSuccess && !found.isPlaceholderData && !list.length ? (
        <p className="m-0 mt-4 text-muted">Nobody by that name.</p>
      ) : null}
      <ul className="m-0 mt-4 flex list-none flex-col gap-3.5 p-0">
        {list.map((p) => (
          <Someone key={p.person.id} p={p} />
        ))}
      </ul>
    </div>
  );
}

function Someone({ p }: { p: AccountInfo }) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const { person } = p;
  const suspend = async (on: boolean) => {
    setBusy(true);
    try {
      await (on ? adminApi.suspend(person.handle) : adminApi.lift(person.handle));
      await qc.invalidateQueries({ queryKey: ['admin'] });
      say(on ? `${person.name} is suspended.` : `${person.name} can sign in again.`);
    } catch (e) {
      say(spaceError(e));
    } finally {
      setBusy(false);
      setSure(false);
    }
  };
  return (
    <li aria-label={person.name} className="rounded-[20px] border-[1.5px] border-ink bg-paper p-3.5">
      <div className="flex items-center gap-3">
        <Avatar a={person.avatar} size={48} />
        <div className="min-w-0 flex-1">
          <p className="m-0 font-bold leading-tight">
            {person.name}
            {p.suspended ? (
              <span className="ml-1.5 rounded-full border-[1.5px] border-ink bg-peach px-2 py-0.5 text-[12px]">
                Suspended
              </span>
            ) : null}
          </p>
          <p className="m-0 mt-0.5 truncate text-sm text-muted">
            {person.handle} · joined{' '}
            {new Date(p.joined).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}
          </p>
        </div>
      </div>
      <p className="m-0 mt-2.5 text-[15px] text-muted">
        {many(p.spaces, 'space', 'spaces')} · {many(p.posts, 'post', 'posts')}
        <br />
        {p.reports
          ? `${many(p.reports, 'report', 'reports')}, ${p.upheld ? `${p.upheld} taken down` : 'nothing wrong'}`
          : 'Never reported'}
      </p>
      <div className="mt-3 flex flex-wrap gap-2.5">
        <Link to="/people/$id" params={{ id: person.id }} className={pill}>
          Profile
        </Link>
        {p.on_team ? (
          <span className="inline-flex min-h-11 items-center font-bold">On the team</span>
        ) : (
          <>
            {p.suspended ? (
              <button type="button" className={pill} disabled={busy} onClick={() => void suspend(false)}>
                Lift suspension
              </button>
            ) : (
              // suspending signs them out everywhere: one more tap to be sure
              <button
                type="button"
                className={pill + (sure ? ' !bg-rust-deep !text-paper' : '')}
                disabled={busy}
                onClick={() => (sure ? void suspend(true) : setSure(true))}
              >
                {sure ? 'Yes, suspend' : 'Suspend'}
              </button>
            )}
            <DeleteAccount person={person} className="" label="Delete" />
          </>
        )}
      </div>
    </li>
  );
}

/** "Delete account", then type their handle to be sure. Used here and on a report about them. */
export function DeleteAccount({
  person,
  onDone,
  className = 'mt-3',
  label = 'Delete account',
}: {
  person: { name: string; handle: string };
  onDone?: () => void;
  className?: string;
  label?: string;
}) {
  const qc = useQueryClient();
  const say = useToast((x) => x.say);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await adminApi.deleteAccount(person.handle);
      say(`${person.name}’s account is deleted.`);
      void qc.invalidateQueries({ queryKey: ['admin'] });
      onDone?.();
    } catch (err) {
      setError(spaceError(err));
    } finally {
      setBusy(false);
    }
  };
  if (!sure)
    return (
      <button type="button" onClick={() => setSure(true)} className={`${className} ${pill} text-rust-deep`}>
        {label}
      </button>
    );
  return (
    <div
      role="alertdialog"
      aria-label={`Delete ${person.name}’s account?`}
      className={`${className} w-full rounded-2xl border-[1.5px] border-rust-deep p-3`}
    >
      <p className="m-0 font-bold">Delete {person.name}’s account?</p>
      <p className="m-0 mb-3 mt-1 text-[14px] text-muted">
        Their posts, comments, photos, letters and friendships go too. This can’t be undone.
      </p>
      <TypeToConfirm name={person.handle} busy={busy} onCancel={() => setSure(false)} onConfirm={() => void go()} />
      {error ? (
        <p role="alert" className="m-0 mt-2 text-sm font-bold text-rust-deep">
          {error}
        </p>
      ) : null}
    </div>
  );
}
