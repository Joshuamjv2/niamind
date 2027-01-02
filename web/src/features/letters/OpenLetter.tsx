import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { errorCode, qk } from '@/data/api';
import { letterLinks } from '@/data/api/letterLinks';
import { postmarkOf } from '@/data/api/postmark';
import { isApiError } from '@/data/http/errors';
import { bringEmojis } from '@/features/emoji/data';
import { useAuth } from '@/features/auth/store';
import { Button, Chip, DidNotLoad, Sheet, useToast, Waiting, Wordmark } from '@/ui';
import { forgetLetter, pendingLetter, rememberLetter } from './pendingLetter';
import { TheLetter } from './TheLetter';

/** A letter from a link, for someone who may not have an account. The page before this one is where they broke the seal. */
export function OpenLetter() {
  const { code } = useParams({ from: '/letter/$code' });
  const qc = useQueryClient();
  const navigate = useNavigate();
  const say = useToast((s) => s.say);
  const signedIn = useAuth((s) => s.status === 'signedIn');
  // back from signing up: no need to read it again, straight to the reply
  const [joining, setJoining] = useState(() => signedIn && pendingLetter() === code);
  const [telling, setTelling] = useState(false);
  const {
    data: l,
    error,
    refetch,
  } = useQuery({
    queryKey: ['open-letter', code],
    queryFn: async () => {
      const opened = await letterLinks.open(code);
      if (!signedIn) bringEmojis(qc, opened.body, opened.emojis ?? []);
      return opened;
    },
    enabled: !joining,
    staleTime: Infinity,
  });

  const writeBack = async () => {
    if (!signedIn) {
      rememberLetter(code);
      return void navigate({ to: '/auth/signup' });
    }
    setJoining(true);
    try {
      const { to, space } = await letterLinks.claim(code);
      forgetLetter();
      void qc.invalidateQueries({ queryKey: qk.circle }); // you're friends now
      void navigate({ to: '/letters/new', search: { to, ...(space ? { space } : {}) }, replace: true });
    } catch (e) {
      forgetLetter();
      setJoining(false);
      if (errorCode(e) === 'yours') say('You wrote this one.');
      else if (!(isApiError(e) && e.status === 404)) say('That did not work. Try again.');
    }
  };
  const once = useRef(false);
  useEffect(() => {
    if (!joining || once.current) return;
    once.current = true;
    void writeBack();
    // oxlint-disable-next-line react/exhaustive-deps
  }, []);

  const gone = isApiError(error) && error.status === 404;
  return (
    <main className="mx-auto min-h-dvh max-w-[480px] px-4 pb-12 pt-5">
      <div className="flex justify-center">
        <Wordmark />
      </div>
      {joining || (!l && !error) ? <Waiting as="page" className="mt-5" /> : null}
      {!joining && error && !gone ? <DidNotLoad error={error} again={refetch} className="mt-8" /> : null}
      {!joining && gone ? (
        <div className="mt-10 text-center">
          <h1 className="m-0 font-display text-2xl font-bold tracking-tight">This letter isn’t here any more</h1>
          <p className="nm-muted mb-6 mt-2">Ask your friend to send another.</p>
          <Button onClick={() => void navigate({ to: '/' })}>Go to Niamind</Button>
        </div>
      ) : null}
      {l && !joining ? (
        <>
          <h1 className="sr-only">A letter from {l.writer}</h1>
          <div className="mt-4">
            <TheLetter
              to={l.name}
              from={l.writer}
              postmark={postmarkOf(new Date(l.written_at))}
              seed={code}
              l={l}
              still={!signedIn}
            />
          </div>
          <section className="mt-7 rounded-[20px] border-[1.5px] border-ink bg-butter p-4">
            <h2 className="m-0 font-display text-xl font-bold tracking-tight">Write back?</h2>
            <p className="m-0 mb-3.5 mt-1 text-[15px] leading-snug">
              {signedIn ? '' : 'Join Niamind and '}
              {signedIn ? 'Your' : 'your'} letter goes to {l.writer} with the next post.
              {l.space ? ` You’re invited to ${l.space} too.` : ''}
            </p>
            <Button className="w-full" onClick={() => void writeBack()}>
              {signedIn ? 'Write back' : 'Join and write back'}
            </Button>
          </section>
          <p className="nm-muted m-0 mt-3 flex flex-wrap items-center justify-center gap-x-2 text-[13px]">
            {signedIn ? null : <span>Free, for 18 and over. Nothing to install.</span>}
            <button
              type="button"
              onClick={() => setTelling(true)}
              className="min-h-11 bg-transparent p-0 text-[13px] font-bold text-muted underline"
            >
              Report this letter
            </button>
            {signedIn ? (
              <Link to="/" className="font-bold text-link">
                Not now
              </Link>
            ) : null}
          </p>
        </>
      ) : null}
      <Sheet open={telling} onClose={() => setTelling(false)} title="Report this letter">
        <Tell code={code} done={() => setTelling(false)} />
      </Sheet>
    </main>
  );
}

const WHY = [
  ['unkind', 'Unkind or bullying'],
  ['sexual', 'Sexual or unwanted'],
  ['spam', 'Spam or selling'],
  ['danger', 'Someone may be in danger'],
  ['other', 'Something else'],
] as const;

function Tell({ code, done }: { code: string; done: () => void }) {
  const say = useToast((s) => s.say);
  const [why, setWhy] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      await letterLinks.report(code, why, note.trim());
      say('Thank you. Our team will look at it.');
      done();
    } catch {
      say('Could not send that. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="What’s wrong">
        {WHY.map(([k, label]) => (
          <Chip key={k} pressed={why === k} className="min-h-11" onClick={() => setWhy(k)}>
            {label}
          </Chip>
        ))}
      </div>
      {why === 'danger' ? (
        <p className="m-0 mt-3 text-[15px] font-bold">If someone is in danger now, call your local emergency number.</p>
      ) : null}
      <textarea
        className="nm-field mt-3"
        rows={3}
        maxLength={500}
        aria-label="Tell us more"
        placeholder={why === 'other' ? 'What’s wrong?' : 'Tell us more (optional)'}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <Button
        className="mt-3 w-full"
        disabled={busy || !why || (why === 'other' && !note.trim())}
        onClick={() => void send()}
      >
        Send
      </Button>
    </div>
  );
}
