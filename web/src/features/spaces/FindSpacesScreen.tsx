import { useState } from 'react';
import { KnownHere } from './KnownHere';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk, type Space } from '@/data/api';
import { Button, DidNotLoad, EmptyPage, Hint, Lock, useToast, Waiting } from '@/ui';
import { BackIcon } from '@/app/shell/icons';
import { useCreate } from '@/features/create/createStore';
import { NO_LINES, spaceError } from './messages';
import { toOpen } from './ToOpen';
import { SpaceBadge } from './SpaceBadge';
import { textOn } from '@/ui/contrast';

function Row({ s }: { s: Space }) {
  const { editSpace, previewJoin } = useCreate();
  const on = textOn(s.colour);
  // on a deep colour (teal, say) the teal main button would melt into the card: use the outlined one
  const main = on.dark ? 'secondary' : 'primary';
  const open = s.status === 'open';
  const chip =
    s.asked === 'waiting'
      ? 'Asked'
      : s.status === 'waiting'
        ? 'Waiting for approval'
        : s.status === 'declined'
          ? 'Not approved'
          : toOpen(s);
  return (
    <article
      className={`relative rounded-[20px] border-[1.5px] border-ink px-3.5 py-3 shadow-[2px_2px_0_var(--color-shadow)] ${open ? 'nm-press' : ''}`}
      style={{ background: s.colour, color: on.ink }}
    >
      <div className="flex items-center gap-3">
        <SpaceBadge space={{ ...s, colour: '#FFFDF8' }} size={44} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h2 className="m-0 text-[17px] font-bold leading-tight">
              {open ? (
                // the whole card opens it
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => previewJoin(s)}
                  className="bg-transparent p-0 text-left font-bold text-inherit after:absolute after:inset-0 after:rounded-[18px]"
                >
                  {s.title}
                </button>
              ) : (
                s.title
              )}
            </h2>
            {s.private ? <Lock /> : null}
            {chip ? (
              <span
                className="rounded-full border-[1.5px] px-2 py-0.5 text-[12px] font-bold"
                style={{
                  borderColor: '#1B2240',
                  color: '#1B2240',
                  background: s.status === 'declined' ? '#E4DDF5' : '#FFF1C7',
                }}
              >
                {chip}
              </span>
            ) : null}
          </div>
          <p className="m-0 mt-0.5 text-[14.5px] leading-snug" style={{ color: on.muted }}>
            {s.about}
          </p>
          {open ? (
            <div className="relative z-10 w-fit">
              <KnownHere space={s} />
            </div>
          ) : null}
          {s.rules?.length ? (
            <p className="m-0 mt-1.5 text-[13px] font-bold" style={{ color: on.muted }}>
              {s.rules.length} house {s.rules.length === 1 ? 'rule' : 'rules'}
            </p>
          ) : null}
        </div>
        {open ? (
          <span aria-hidden="true" className="flex-none text-2xl font-bold leading-none">
            ›
          </span>
        ) : null}
      </div>
      {s.no ? (
        <p className="m-0 mt-3 rounded-2xl border-[1.5px] border-ink bg-paper px-3.5 py-2.5 text-[15px] leading-snug text-ink [overflow-wrap:anywhere]">
          <b>{NO_LINES[s.no.reason]}.</b> {s.no.words}
        </p>
      ) : null}
      {open ? null : <Mine s={s} main={main} edit={() => editSpace(s)} />}
    </article>
  );
}

/** One you started that isn't open yet: change it (and send it again), or let it go. */
function Mine({ s, main, edit }: { s: Space; main: 'primary' | 'secondary'; edit: () => void }) {
  const qc = useQueryClient();
  const say = useToast((x) => x.say);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    setBusy(true);
    try {
      await api.deleteSpace(s.id);
      await qc.invalidateQueries({ queryKey: ['spaces'] });
      say(`${s.title} is deleted.`);
    } catch (e) {
      say(spaceError(e));
      setBusy(false);
    }
  };
  if (sure)
    return (
      <div role="alertdialog" aria-label={`Delete ${s.title}?`} className="mt-3 flex flex-wrap items-center gap-2.5">
        <p className="m-0 mr-1 font-bold">Delete it?</p>
        <Button variant="secondary" className="text-rust-deep" disabled={busy} onClick={() => void remove()}>
          Yes, delete
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => setSure(false)}>
          Keep it
        </Button>
      </div>
    );
  return (
    <div className="mt-3 flex flex-wrap gap-2.5">
      <Button variant={s.status === 'declined' ? main : 'secondary'} onClick={edit}>
        {s.status === 'declined' ? 'Edit and send again' : 'Edit'}
      </Button>
      <Button variant="secondary" className="text-rust-deep" onClick={() => setSure(true)}>
        Delete
      </Button>
    </div>
  );
}

/** Find a space: search, join one, or start your own. */
export function FindSpacesScreen() {
  const [q, setQ] = useState('');
  const startSpace = useCreate((x) => x.startSpace);
  const {
    data: list = [],
    isPending,
    isSuccess,
    error,
    refetch,
  } = useQuery({
    queryKey: qk.findSpaces(q),
    queryFn: () => api.findSpaces(q),
    refetchInterval: 15_000,
  });
  const mine = list.filter((s) => s.status !== 'open');
  const rest = list.filter((s) => !mine.includes(s));

  return (
    <div className="pb-6">
      <header className="flex items-center gap-1.5 pb-1 pt-3.5">
        <Link
          to="/out-there"
          aria-label="Back to your spaces"
          className="-ml-2 grid size-11 flex-none place-items-center text-ink"
        >
          <BackIcon />
        </Link>
        <h1 className="m-0 font-display text-2xl font-bold tracking-tight">Find a space</h1>
      </header>
      <Hint id="find-spaces" className="mb-3 text-[15px] leading-snug text-muted">
        Small communities around everyday life.
      </Hint>
      <input
        className="nm-field"
        type="search"
        aria-label="Search spaces"
        placeholder="Try cooking, walks, home"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {mine.length ? (
        <>
          <h2 className="nm-heading mb-3 mt-5">Yours</h2>
          <div className="flex flex-col gap-2.5">
            {mine.map((s) => (
              <Row key={s.id} s={s} />
            ))}
          </div>
        </>
      ) : null}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-[20px] border-2 border-dashed border-ink py-2.5 pl-4 pr-3">
        <p className="m-0 font-bold">Can’t find yours?</p>
        <Button onClick={startSpace}>Start a space</Button>
      </div>
      <h2 className="nm-heading mb-3 mt-5">{q ? 'What we found' : 'You might like'}</h2>
      {isPending ? <Waiting as="cards" /> : null}
      {error && !list.length ? <DidNotLoad error={error} again={refetch} /> : null}
      {isSuccess && rest.length === 0 ? (
        <EmptyPage art="search" line={q.trim() ? `No space for “${q.trim()}” yet` : 'You’re in all of them'}>
          <Button onClick={startSpace}>Start a space</Button>
        </EmptyPage>
      ) : null}
      <div className="flex flex-col gap-2.5">
        {rest.map((s) => (
          <Row key={s.id} s={s} />
        ))}
      </div>
    </div>
  );
}
