import { useQuery } from '@tanstack/react-query';
import { authApi } from '@/data/api/auth';
import { env } from '@/lib/env';
import { hasWriting, useJournalCopy } from '@/data/journal/sync';
import { Button } from '@/ui';
import { pausedLine } from './CopySheet';
import { useCopySheet } from './copyStore';

const when = (at: number) => {
  const d = new Date(at);
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? `today at ${time}` : `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} at ${time}`;
};

/** Ask for the code; if this browser already has writing in it, ask whose it is first. */
export const askToOpen = () => void hasWriting().then((some) => useCopySheet.getState().go(some ? 'merge' : 'open'));

/** Settings: where your journal lives. */
export function CopyCard() {
  const { status, at, problem, busy, spare } = useJournalCopy();
  const ids = useQuery({ queryKey: ['me', 'identities'], queryFn: authApi.identities, retry: false, enabled: !env.useMocks });
  const go = useCopySheet((s) => s.go);
  if (status === 'unknown') return <p className="m-0 mt-2">{problem ? pausedLine(problem) : 'One moment…'}</p>;
  if (status === 'off')
    return (
      <>
        <p className="m-0 mb-3 mt-2">Only on this device.</p>
        <Button variant="secondary" onClick={() => go('ask')}>Keep a copy in my account</Button>
      </>
    );
  if (status === 'locked')
    return (
      <>
        <p className="m-0 mb-3 mt-2">There’s a locked copy in your account. It isn’t open on this device yet.</p>
        <Button onClick={askToOpen}>Open your journal</Button>
      </>
    );
  return (
    <>
      <p className="m-0 mt-2">On this device, with a locked copy in your account.</p>
      <p role="status" className="m-0 mb-3 text-muted">{busy && !at ? 'Copying…' : problem ? pausedLine(problem) : at ? `Copied ${when(at)}` : 'Copying…'}</p>
      <div className="flex flex-wrap gap-2.5">
        <Button variant="secondary" onClick={() => go('see')}>See my code</Button>
        <Button variant="secondary" onClick={() => go('change')}>Change code</Button>
        {!spare && ids.data?.has_password ? <Button variant="secondary" onClick={() => go('sparelater')}>Let my password open it</Button> : null}
      </div>
      <button type="button" onClick={() => go('stop')} className="mt-2 min-h-11 bg-transparent p-0 font-bold text-rust">Stop keeping a copy</button>
    </>
  );
}

/** On the journal itself, when there's a copy this device hasn't opened. */
export function LockedNote() {
  const status = useJournalCopy((s) => s.status);
  if (status !== 'locked') return null;
  return (
    <section aria-label="Your locked journal" className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border-[1.5px] border-ink bg-paper p-3.5">
      <p className="m-0 min-w-0 flex-1 basis-40 font-bold leading-snug">Your journal is locked on this device.</p>
      <Button onClick={askToOpen}>Open it</Button>
    </section>
  );
}
