import { useEffect, useState, type FormEvent } from 'react';
import { create } from 'zustand';
import { useJournal } from '@/data/journal/keeper';
import {
  deleteOldCopy,
  forgetOldPages,
  lookForOldPages,
  moveOld,
  moveOldCopy,
  useOldPages,
} from '@/data/journal/moving';
import { notMine } from '@/data/device/whose';
import { firstTime } from '@/data/push/push';
import { useAuth } from '@/features/auth/store';
import { describeError } from '@/features/auth/messages';
import { Button, PasswordField, Sheet, useToast } from '@/ui';

/**
 * Journals used to stay on the phone. Asked once, when there's something here: shall we move it to your account?
 * Put off, it waits as a card in the journal.
 */
type Step = 'pages' | 'copy';
export const useMoveSheet = create<{
  step: Step | null;
  then: (() => void) | null;
  go: (step: Step | null, then?: () => void) => void;
}>((set) => ({ step: null, then: null, go: (step, then) => set({ step, then: then ?? null }) }));

const when = (t: number) => {
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return new Date(t).toLocaleDateString(undefined, { weekday: 'long' });
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
};
const many = (n: number, one: string, more: string) => (n === 1 ? `1 ${one}` : `${n} ${more}`);

/** Looks for old pages once the journal is open, and asks about them the first time. */
export function useMoveJournal(user: string | undefined) {
  const ready = useJournal((s) => s.status === 'ready');
  useEffect(() => {
    if (!user || !ready) return;
    let here = true;
    void lookForOldPages(user, !useAuth.getState().fresh).then((found) => {
      const copy = useJournal.getState().oldCopy;
      if (here && (found || copy) && firstTime('move', user)) useMoveSheet.getState().go(found ? 'pages' : 'copy');
    });
    return () => {
      here = false;
      useMoveSheet.getState().go(null);
      forgetOldPages();
    };
  }, [user, ready]);
}

/** In the journal, for as long as something hasn't moved. */
export function MoveCard() {
  const found = useOldPages((s) => s.found);
  const copy = useJournal((s) => s.oldCopy);
  const go = useMoveSheet((s) => s.go);
  if (!found && !copy) return null;
  return (
    <section
      aria-label="Not in your account yet"
      className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border-[1.5px] border-ink bg-paper p-3.5"
    >
      <p className="m-0 min-w-0 flex-1 basis-40 font-bold leading-snug">
        {!found
          ? 'You have older pages, locked with a code.'
          : found.sure
            ? 'Some of your journal is still only on this phone.'
            : 'There’s a journal on this phone. Is it yours?'}
      </p>
      <Button onClick={() => go(found ? 'pages' : 'copy')}>
        {!found ? 'Open them' : found.sure ? 'Move it' : 'See'}
      </Button>
    </section>
  );
}

export function MoveSheet() {
  const { step, then, go } = useMoveSheet();
  const found = useOldPages((s) => s.found);
  const user = useAuth((s) => s.user?.id);
  const title =
    step === 'copy'
      ? 'Your older pages'
      : found && !found.sure
        ? 'Is this journal yours?'
        : 'Move your journal to your account?';
  const done = () => {
    go(null);
    then?.();
  };
  return (
    <Sheet open={!!step} onClose={() => go(null)} title={title}>
      {step === 'pages' && found && user ? <Pages key={found.name + found.upTo} user={user} done={done} /> : null}
      {step === 'copy' && user ? <Copy user={user} done={done} /> : null}
    </Sheet>
  );
}

function Pages({ user, done }: { user: string; done: () => void }) {
  const [found] = useState(() => useOldPages.getState().found!);
  const go = useMoveSheet((s) => s.go);
  const say = useToast((s) => s.say);
  const [busy, setBusy] = useState(false);
  const next = () => {
    if (useOldPages.getState().found) return setBusy(false); // another one to ask about
    if (useJournal.getState().oldCopy) return go('copy');
    done();
  };
  const move = async () => {
    setBusy(true);
    try {
      await moveOld(user, found);
      if (useJournal.getState().oldCopy) await moveOldCopy(user).catch(() => false); // this phone may have it open
      say('Your journal is in your account.');
      next();
    } catch (e) {
      setBusy(false);
      say(`Not all of it moved. ${describeError(e)}`);
    }
  };
  const no = async () => {
    await notMine(user);
    await lookForOldPages(user);
    next();
  };
  const much = found.pages
    ? many(found.pages, 'page', 'pages')
    : many(found.other, 'note or to-do', 'notes and to-dos');
  return (
    <div className="pt-1">
      <p className="m-0 text-[17px]">
        {much}, the last from {when(found.last)}.
      </p>
      <p className="m-0 mt-2 text-muted">You’ll have it on any device you sign in on. It stays private to you.</p>
      <Button className="mt-5 w-full" disabled={busy} onClick={() => void move()}>
        {busy ? 'Moving…' : found.sure ? 'Move it' : 'Yes, move it to my account'}
      </Button>
      <Button
        variant="secondary"
        className="mt-3 w-full"
        disabled={busy}
        onClick={() => (found.sure ? done() : void no())}
      >
        {found.sure ? 'Not now' : 'No, it isn’t mine'}
      </Button>
    </div>
  );
}

/** A copy from when journals were locked with a code first. */
function Copy({ user, done }: { user: string; done: () => void }) {
  const say = useToast((s) => s.say);
  const [secret, setSecret] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [lost, setLost] = useState(false);
  const run = async (what: () => Promise<boolean | void>, after: string) => {
    setBusy(true);
    setError('');
    try {
      if ((await what()) === false) setError('That isn’t it. Try again.');
      else {
        say(after);
        done();
      }
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };
  if (lost)
    return (
      <div className="pt-1">
        <p className="m-0 text-[17px]">Without the code, nobody can open them. Delete them?</p>
        <Button
          variant="secondary"
          className="mt-5 w-full text-rust-deep"
          disabled={busy}
          onClick={() => void run(deleteOldCopy, 'Deleted.')}
        >
          Delete them
        </Button>
        <Button variant="secondary" className="mt-3 w-full" disabled={busy} onClick={() => setLost(false)}>
          Keep them
        </Button>
        {error ? (
          <p role="alert" className="m-0 mt-2 font-bold text-rust-deep">
            {error}
          </p>
        ) : null}
      </div>
    );
  return (
    <form
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void run(() => moveOldCopy(user, secret || undefined), 'Your older pages are in your journal.');
      }}
    >
      <PasswordField
        label="Your old journal code"
        autoComplete="off"
        value={secret}
        onChange={(e) => setSecret(e.target.value)}
        error={error}
      />
      <Button type="submit" className="mt-4 w-full" disabled={busy || !secret}>
        {busy ? 'Opening…' : 'Put them in my journal'}
      </Button>
      <div className="mt-2 flex justify-between">
        <button type="button" className="min-h-11 bg-transparent px-1 font-bold text-link" onClick={done}>
          Not now
        </button>
        <button
          type="button"
          className="min-h-11 bg-transparent px-1 font-bold text-muted"
          onClick={() => setLost(true)}
        >
          I lost the code
        </button>
      </div>
    </form>
  );
}
