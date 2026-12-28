import { useDeferredValue, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { api } from '@/data/api';
import { adminApi, PEOPLE_PAGE, type AccountInfo, type PeopleShown } from '@/data/api/admin';
import { spaceError } from '@/features/spaces/messages';
import { Avatar, Chip, DidNotLoad, Dots, EmptyPage, Sheet, TypeToConfirm, useToast, Waiting } from '@/ui';

const pill =
  'inline-flex min-h-11 items-center rounded-full border-[1.5px] border-ink bg-paper px-4 text-[15px] font-bold text-ink no-underline disabled:opacity-50';
const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;

const SHOWN: [PeopleShown, string][] = [
  ['everyone', 'Newest'],
  ['reported', 'Reported'],
  ['suspended', 'Suspended'],
];
const day = (iso: string) => {
  const d = new Date(iso);
  const ago = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86_400_000);
  if (ago <= 1) return ago === 1 ? 'yesterday' : 'today';
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }),
  });
};

/** Everyone on Niamind, newest first. Tap someone for how they're doing here, and what can be done. */
export function TeamPeople() {
  const [q, setQ] = useState('');
  const [show, setShow] = useState<PeopleShown>('everyone');
  const [open, setOpen] = useState<string | null>(null);
  const asked = useDeferredValue(q.trim().replace(/^@/, ''));
  const found = useInfiniteQuery({
    queryKey: ['admin', 'people', asked, show],
    queryFn: ({ pageParam }) => adminApi.people({ q: asked, show, after: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.length >= PEOPLE_PAGE ? last.at(-1)!.person.id : undefined),
    placeholderData: (was) => was,
  });
  const list = found.data?.pages.flat() ?? [];
  const one = list.find((p) => p.person.id === open);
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
      <div className="mt-2.5 flex gap-2" role="group" aria-label="Show">
        {SHOWN.map(([k, label]) => (
          <Chip key={k} pressed={show === k} className="min-h-11" onClick={() => setShow(k)}>
            {label}
          </Chip>
        ))}
      </div>
      {found.isPending ? <Waiting as="rows" n={6} className="mt-2.5" /> : null}
      {found.isError ? <DidNotLoad error={found.error} again={found.refetch} /> : null}
      {found.isSuccess && !found.isPlaceholderData && !list.length ? (
        <EmptyPage
          art={asked ? 'search' : show === 'everyone' ? 'friends' : 'quiet'}
          line={
            asked
              ? `Nobody called “${asked}”`
              : { everyone: 'People go here', reported: 'Nobody reported', suspended: 'Nobody suspended' }[show]
          }
        />
      ) : null}
      {list.length ? (
        <ul className="m-0 mt-2.5 list-none rounded-[20px] border-[1.5px] border-ink bg-paper px-3 py-0.5">
          {list.map((p) => (
            <li key={p.person.id} className="border-t border-dashed border-line first:border-t-0">
              <button
                type="button"
                onClick={() => setOpen(p.person.id)}
                className="flex min-h-14 w-full items-center gap-3 bg-transparent py-1.5 text-left text-ink"
              >
                <Avatar a={p.person.avatar} size={38} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold leading-tight">
                    {p.person.name} {p.suspended ? <Suspended /> : null}
                  </span>
                  <span className="block truncate text-sm text-muted">
                    {p.person.handle} · {day(p.joined)}
                  </span>
                </span>
                <span aria-hidden="true" className="text-xl text-muted">
                  ›
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {found.hasNextPage ? (
        <button
          type="button"
          className={`${pill} mt-3`}
          disabled={found.isFetchingNextPage}
          onClick={() => void found.fetchNextPage()}
        >
          {found.isFetchingNextPage ? <Dots /> : 'Show more'}
        </button>
      ) : null}
      <Sheet open={!!one} onClose={() => setOpen(null)} title={one?.person.name ?? 'Someone'}>
        {one ? <Someone p={one} /> : null}
      </Sheet>
    </div>
  );
}

const Suspended = () => (
  <span className="ml-1 rounded-full border-[1.5px] border-ink bg-peach px-2 py-0.5 text-[12px] font-bold">
    Suspended
  </span>
);

function Someone({ p }: { p: AccountInfo }) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const { person } = p;
  // their email, which only Niamind's owner gets
  const { data: card } = useQuery({
    queryKey: ['person', person.id],
    queryFn: () => api.personCard(person.id),
  });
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
    <div>
      <div className="flex items-center gap-3">
        <Avatar a={person.avatar} size={48} />
        <div className="min-w-0 flex-1">
          <p className="m-0 font-bold leading-tight">
            {person.handle} {p.suspended ? <Suspended /> : null}
          </p>
          {card?.email ? <p className="m-0 mt-0.5 text-sm text-muted">{card.email}</p> : null}
          <p className="m-0 mt-0.5 truncate text-sm text-muted">
            Joined {new Date(p.joined).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}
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
    </div>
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
