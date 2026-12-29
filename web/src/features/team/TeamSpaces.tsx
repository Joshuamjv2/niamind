import { useState, type FormEvent } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { adminApi, type AdminSpace } from '@/data/api/admin';
import { useCreate } from '@/features/create/createStore';
import { findAnyone, PersonField } from '@/features/people/PersonField';
import { spaceError } from '@/features/spaces/messages';
import { RemoveKeeper } from '@/features/spaces/RemoveKeeper';
import { SpaceBadge } from '@/features/spaces/SpaceBadge';
import { Button, Chip, DidNotLoad, EmptyPage, Lock, Sheet, TypeToConfirm, useToast, Waiting } from '@/ui';

const SHOW = { all: 'All', waiting: 'Waiting', nobody: 'Nobody in charge' } as const;
const numbers = (s: AdminSpace) =>
  `${s.memberCount} ${s.memberCount === 1 ? 'person' : 'people'} · ${s.postCount} ${s.postCount === 1 ? 'post' : 'posts'}`;
const CHIP: Partial<Record<AdminSpace['status'], string>> = { waiting: 'Waiting', declined: 'Not approved' };

/** Every space: find one, start one, and a tap for what can be done with it. */
export function TeamSpaces() {
  const startSpace = useCreate((s) => s.startSpace);
  const spaces = useQuery({ queryKey: ['admin', 'spaces'], queryFn: adminApi.spaces });
  const [q, setQ] = useState('');
  const [show, setShow] = useState<keyof typeof SHOW>('all');
  const [open, setOpen] = useState<string | null>(null);
  const all = spaces.data ?? [];
  const t = q.trim().toLowerCase();
  const list = all.filter(
    (s) =>
      (!t || `${s.title} ${s.about}`.toLowerCase().includes(t)) &&
      (show === 'all' || (show === 'waiting' ? s.status !== 'open' : s.status === 'open' && !s.keepers?.length)),
  );
  const one = all.find((s) => s.id === open);

  return (
    <div>
      <div className="flex gap-2.5">
        <input
          className="nm-field min-w-0 flex-1"
          type="search"
          aria-label="Find a space"
          placeholder="Find a space"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Button onClick={startSpace}>New</Button>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {(Object.keys(SHOW) as (keyof typeof SHOW)[]).map((k) => (
          <Chip key={k} pressed={show === k} className="min-h-11" onClick={() => setShow(k)}>
            {SHOW[k]}
          </Chip>
        ))}
      </div>
      {spaces.isPending ? <Waiting as="rows" className="mt-2.5" /> : null}
      {spaces.isError ? <DidNotLoad error={spaces.error} again={spaces.refetch} /> : null}
      {spaces.isSuccess && !list.length ? (
        <EmptyPage
          art={t ? 'search' : all.length ? 'quiet' : 'table'}
          line={t ? `No space for “${q.trim()}”` : all.length ? 'None right now' : 'The first space goes here'}
        />
      ) : null}
      {list.length ? (
        <ul className="m-0 mt-2.5 list-none rounded-[20px] border-[1.5px] border-ink bg-paper px-3 py-0.5">
          {list.map((s) => (
            <li key={s.id} className="border-t border-dashed border-line first:border-t-0">
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => setOpen(s.id)}
                className="flex min-h-14 w-full items-center gap-3 bg-transparent py-1.5 text-left text-ink"
              >
                <SpaceBadge space={s} size={38} />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-1.5 font-bold leading-tight">
                    {s.title}
                    {s.private ? <Lock size={14} /> : null}
                    {CHIP[s.status] ? (
                      <span className="rounded-full border-[1.5px] border-ink bg-butter px-2 text-[12px]">
                        {CHIP[s.status]}
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-0.5 block truncate text-sm text-muted">
                    {[numbers(s), s.keepers?.map((k) => k.name.split(' ')[0]).join(', ')].filter(Boolean).join(' · ')}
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
      <Sheet open={!!one} onClose={() => setOpen(null)} title={one?.title ?? ''}>
        {one ? <OneSpace key={one.id} s={one} done={() => setOpen(null)} /> : null}
      </Sheet>
    </div>
  );
}

function OneSpace({ s, done }: { s: AdminSpace; done: () => void }) {
  const qc = useQueryClient();
  const say = useToast((x) => x.say);
  const navigate = useNavigate();
  const editSpace = useCreate((x) => x.editSpace);
  const [handle, setHandle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [off, setOff] = useState<{ name: string; handle: string } | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin'] });

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await refresh();
      void qc.invalidateQueries({ queryKey: ['spaces'] });
      say(done);
      return true;
    } catch (e) {
      setError(spaceError(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const h = handle.trim().replace(/^@/, '');
    if (!h) return;
    if (await run(() => adminApi.addKeeper(s.id, h), `@${h} now looks after ${s.title}.`)) setHandle('');
  };

  return (
    <div>
      <p className="m-0 text-[15px] text-muted">
        {numbers(s)}
        {s.fromPage ? ` · ${s.fromPage} from its page` : ''}
      </p>
      <div className="mt-3">
        <p className="m-0 text-[13px] font-bold">In charge</p>
        {s.keepers?.length ? (
          <ul className="m-0 mt-1.5 flex list-none flex-wrap gap-1.5 p-0">
            {s.keepers.map((k) => (
              <li
                key={k.handle}
                className="flex items-center gap-1 rounded-full border-[1.5px] border-ink bg-mint py-0.5 pl-3 pr-1 text-[14px] font-bold"
              >
                {k.name} <span className="font-semibold text-muted">{k.handle}</span>
                <button
                  type="button"
                  disabled={busy}
                  aria-label={`Take ${k.name} off ${s.title}`}
                  onClick={() => setOff({ name: k.name, handle: k.handle })}
                  className="grid size-8 place-items-center rounded-full text-[17px] leading-none"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 mt-0.5 text-[14px] text-muted">Nobody yet.</p>
        )}
        <RemoveKeeper
          keeper={off}
          space={s.title}
          busy={busy}
          error={error}
          onClose={() => setOff(null)}
          onConfirm={(k) =>
            void run(() => adminApi.removeKeeper(s.id, k.handle), `${k.name} no longer looks after ${s.title}.`).then(
              (ok) => ok && setOff(null),
            )
          }
        />
        <form onSubmit={(e) => void add(e)} className="mt-2 flex items-start gap-2">
          <PersonField
            label={`Someone to put in charge of ${s.title}`}
            value={handle}
            onChange={setHandle}
            find={findAnyone}
            not={s.keepers?.map((k) => k.handle)}
            none="Nobody by that name"
          />
          <Button type="submit" variant="secondary" disabled={busy || !handle.trim()}>
            Add
          </Button>
        </form>
      </div>

      {error ? (
        <p role="alert" className="m-0 mt-2 text-sm font-bold text-rust-deep">
          {error}
        </p>
      ) : null}

      {confirming ? (
        <div
          role="alertdialog"
          aria-label={`Delete ${s.title}?`}
          className="mt-4 rounded-2xl border-[1.5px] border-rust-deep p-3"
        >
          <p className="m-0 mb-3 font-bold">Delete {s.title} for good?</p>
          <TypeToConfirm
            name={s.title}
            busy={busy}
            onCancel={() => setConfirming(false)}
            onConfirm={() =>
              void run(() => adminApi.deleteSpace(s.id), `${s.title} is deleted.`).then((ok) => ok && done())
            }
          />
        </div>
      ) : (
        <div className="mt-5 flex flex-wrap items-center gap-2.5">
          {s.status === 'open' ? (
            <Button
              variant="secondary"
              onClick={() => {
                done();
                // in it: straight in. Not in it: the page anyone sees before joining
                if (s.joined) void navigate({ to: '/out-there', search: { space: s.id } });
                else void navigate({ to: '/space/$slug', params: { slug: s.id } });
              }}
            >
              Open
            </Button>
          ) : null}
          <Button
            variant="secondary"
            onClick={() => {
              done();
              editSpace(s);
            }}
          >
            Edit
          </Button>
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="ml-auto min-h-11 bg-transparent px-1.5 text-[15px] font-bold text-rust-deep"
          >
            Delete
          </button>
        </div>
      )}
    </div>
  );
}
