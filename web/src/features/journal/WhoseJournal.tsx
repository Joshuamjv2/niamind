import { useRouterState } from '@tanstack/react-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { answerWhose, openJournal, useWhose, type Asked } from '@/data/device/whose';
import { useAuth } from '@/features/auth/store';
import { Button, Splash, useToast, Wordmark } from '@/ui';

const when = (t: number) => {
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return new Date(t).toLocaleDateString(undefined, { weekday: 'long' });
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
};
const many = (n: number, one: string, more: string) => (n === 1 ? `1 ${one}` : `${n} ${more}`);

/**
 * Nothing of the app draws for someone signed in until their own journal is the one that's open. The sign-in
 * screens carry on as they were: they show no journal, and finish what they were doing.
 */
export function JournalGate({ children }: { children: ReactNode }) {
  const status = useAuth((s) => s.status);
  const user = useAuth((s) => (s.status === 'signedIn' ? s.user?.id : undefined));
  const { user: open, asked } = useWhose();
  const signingIn = useRouterState({ select: (s) => s.location.pathname.startsWith('/auth') });
  const resumed = useRef(true); // already signed in when the app opened, rather than just now
  const known = useRef(false); // until we know who's here, wait: a page drawn now would only be swapped out
  if (status !== 'loading') known.current = true;
  if (!user) resumed.current = !signingIn;
  useEffect(() => {
    if (user) void openJournal(user, resumed.current);
  }, [user]);
  if (signingIn || open === user) return children;
  if (!user) return known.current ? children : <Splash />;
  if (asked) return <Question user={user} asked={asked} />;
  return <Splash />;
}

/** Only on a device that more than one account used before each had its own journal. */
function Question({ user, asked }: { user: string; asked: Asked }) {
  const say = useToast((s) => s.say);
  const [busy, setBusy] = useState(false);
  const answer = async (mine: boolean) => {
    setBusy(true);
    try {
      await answerWhose(user, mine);
    } catch {
      say('That did not work. Try again.');
      setBusy(false);
    }
  };
  const much = asked.pages ? many(asked.pages, 'page', 'pages') : many(asked.other, 'note or to-do', 'notes and to-dos');
  return (
    <div className="grid min-h-dvh place-items-center bg-cream px-5 py-10">
      <div className="w-full max-w-[420px]">
        <div className="mb-6 flex justify-center"><Wordmark height={32} /></div>
        <main className="rounded-[26px] border-[1.5px] border-ink bg-paper p-6 text-center shadow-hard">
          <svg aria-hidden="true" viewBox="12 2 72 80" width="84" height="84" fill="none" stroke="var(--color-ink)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className="mx-auto mb-3 block">
            <rect x="20" y="8" width="54" height="68" rx="7" fill="var(--color-butter)" />
            <path d="M31 8v68M41 26h22M41 37h22M41 48h13" />
            <path d="M60 58l14-16 7 6-14 16-9 3z" fill="var(--color-mustard)" />
          </svg>
          <h1 className="m-0 font-display text-[26px] font-bold leading-tight tracking-tight">Is this journal yours?</h1>
          <p className="m-0 mt-2 text-muted">{much}, the last from {when(asked.last)}</p>
          {asked.taken ? <p className="m-0 mt-1 text-muted">Another account on this phone has it now.</p> : null}
          <Button className="mt-5 w-full" disabled={busy} onClick={() => void answer(true)}>Yes, it’s mine</Button>
          <Button variant="secondary" className="mt-3 w-full" disabled={busy} onClick={() => void answer(false)}>{asked.taken ? 'No' : 'No, start mine empty'}</Button>
        </main>
      </div>
    </div>
  );
}
