import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { env } from '@/lib/env';
import { authApi } from '@/data/api/auth';
import { isApiError } from '@/data/http/errors';
import { useNavigate } from '@tanstack/react-router';
import { describeError } from '@/features/auth/messages';
import { useAuth } from '@/features/auth/store';
import { MIN_CODE, newCode, tidyCode } from '@/data/journal/lock';
import { changeCode, hasWriting, keepSpare, openCopy, seeCode, startCopy, stopCopy, syncJournal, useJournalCopy } from '@/data/journal/sync';
import { Button, Check, PasswordField, Sheet, Tabs, useToast } from '@/ui';
import { useCopySheet, type CopyStep } from './copyStore';

const TITLES: Record<CopyStep, string> = {
  ask: 'Keep a copy of your journal',
  mine: 'Is this your journal?',
  code: 'Your journal code',
  spare: 'If you lose your code',
  sparelater: 'If you lose your code',
  copying: 'Copying your journal',
  open: 'Open your journal',
  merge: 'Is this your writing?',
  password: 'Open it with your password',
  nocode: 'No code?',
  again: 'Start a new journal?',
  see: 'Your journal code',
  change: 'A new journal code',
  stop: 'Stop keeping a copy?',
};

/** Everything about the locked copy, one step at a time, in one sheet. */
export function CopySheet() {
  const { step, go } = useCopySheet();
  const copy = useJournalCopy();
  const paused = step === 'copying' && !!copy.problem;
  const done = step === 'copying' && !copy.problem && !copy.busy && copy.at !== null;
  const title = !step ? '' : paused ? (copy.problem === 'full' ? 'No room left' : 'Paused') : done ? 'Your journal is ready' : TITLES[step];
  return (
    <Sheet open={!!step} onClose={() => go(null)} title={title}>
      {step ? (
        <Step key={step}>
          <Body step={step} />
        </Step>
      ) : null}
    </Sheet>
  );
}

/** Each new step takes the focus, so a keyboard or screen reader carries on from its top, not from a button that's gone. */
function Step({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return <div ref={ref} tabIndex={-1} className="pt-2 text-[16px] leading-relaxed outline-none">{children}</div>;
}

const P = ({ children, className = '' }: { children: ReactNode; className?: string }) => <p className={`m-0 mb-3.5 ${className}`}>{children}</p>;
const Two = ({ children }: { children: ReactNode }) => <div className="mt-4 flex flex-wrap gap-2.5 [&>*]:flex-1">{children}</div>;
const LinkButton = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <button type="button" onClick={onClick} className="mx-auto mt-2 block min-h-11 bg-transparent px-3 font-bold text-link underline underline-offset-2">{children}</button>
);
const DANGER = '!bg-rust-deep !text-paper';

function Body({ step }: { step: CopyStep }) {
  switch (step) {
    case 'ask':
      return <Ask />;
    case 'mine':
      return <Whose />;
    case 'code':
      return <NewCode start />;
    case 'change':
      return <NewCode />;
    case 'spare':
    case 'sparelater':
      return <SpareKey first={step === 'spare'} />;
    case 'copying':
      return <Copying />;
    case 'open':
    case 'merge':
      return <Open merge={step === 'merge'} />;
    case 'password':
      return <ByPassword />;
    case 'nocode':
      return <NoCode />;
    case 'again':
      return <StartAgain />;
    case 'see':
      return <SeeCode />;
    case 'stop':
      return <Stop />;
  }
}

function Ask() {
  const go = useCopySheet((s) => s.go);
  return (
    <>
      <P>Open it on any phone or computer you sign in on.</P>
      <P>The copy is locked. Only you can open it.</P>
      <Two>
        <Button variant="secondary" onClick={() => go(null)}>Not now</Button>
        <Button onClick={() => void hasWriting().then((some) => go(some ? 'mine' : 'code'))}>Keep a copy</Button>
      </Two>
    </>
  );
}

/** A journal belongs to the browser it was written in, not to an account: on a shared phone, ask first. */
function Whose() {
  const go = useCopySheet((s) => s.go);
  const handle = useAuth((s) => s.user?.handle);
  const navigate = useNavigate();
  return (
    <>
      <P>Everything written in this browser will go into <b className="[overflow-wrap:anywhere]">@{handle}</b>’s account.</P>
      <P>If you share this phone or computer, check there’s nobody else’s writing in it.</P>
      <LinkButton onClick={() => { go(null); void navigate({ to: '/journal' }); }}>Look at the journal first</LinkButton>
      <Two>
        <Button variant="secondary" onClick={() => go(null)}>Not now</Button>
        <Button onClick={() => go('code')}>It’s mine</Button>
      </Two>
    </>
  );
}

function CodeBox({ code }: { code: string }) {
  const say = useToast((s) => s.say);
  const text = `My Niamind journal code: ${code}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      say('Copied.');
    } catch {
      say('That did not work. Write it down instead.');
    }
  };
  const send = async () => {
    if (navigator.share) return void (await navigator.share({ text }).catch(() => {})); // closing the share menu isn't a mistake
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    a.download = 'niamind-journal-code.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (
    <>
      <p data-testid="journal-code" className="m-0 select-all rounded-2xl border-[1.5px] border-ink bg-paper p-4 text-center text-[22px] font-extrabold leading-snug [overflow-wrap:anywhere]">{code}</p>
      <div className="mt-3 flex flex-wrap gap-2.5 [&>*]:flex-1">
        <Button variant="secondary" onClick={() => void copy()}>Copy</Button>
        <Button variant="secondary" onClick={() => void send()}>{typeof navigator.share === 'function' ? 'Save or send' : 'Save as a file'}</Button>
      </div>
    </>
  );
}

/** The one field for a code: its name stays on screen, and it can be pasted. */
function CodeField({ label, value, onChange, error }: { label: string; value: string; onChange: (v: string) => void; error?: string }) {
  const id = useId();
  return (
    <>
      <label htmlFor={id} className="mb-1.5 block font-bold">{label}</label>
      <input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-e` : undefined}
        className="min-h-12 w-full rounded-2xl border-[1.5px] border-ink bg-paper px-4 text-[17px] aria-[invalid=true]:border-2 aria-[invalid=true]:border-rust"
      />
      {error ? <p id={`${id}-e`} role="alert" className="m-0 mt-2 font-bold text-rust"><span aria-hidden="true">✕ </span>{error}</p> : null}
    </>
  );
}

/** A code to keep: ours to begin with, or one of their own. For a first copy, and for changing it later. */
function NewCode({ start = false }: { start?: boolean }) {
  const go = useCopySheet((s) => s.go);
  const user = useAuth((s) => s.user);
  const say = useToast((s) => s.say);
  const [given] = useState(newCode);
  const [mine, setMine] = useState(false);
  const [typed, setTyped] = useState('');
  const own = mine ? typed : null;
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!user) return null;

  async function next(e: FormEvent) {
    e.preventDefault();
    if (own !== null && tidyCode(own).length < MIN_CODE) return setError(`Use at least ${MIN_CODE} characters. A few words work well.`);
    if (!saved) return setError('Save your code first, then tick the box.');
    const code = own ?? given;
    setBusy(true);
    setError('');
    try {
      if (start) {
        const password = hasPassword();
        const going = startCopy(user!.id, code);
        // the copy itself has its own screen; only failing to begin belongs here
        await Promise.race([going, new Promise<void>((ok) => { const stop = useJournalCopy.subscribe((s) => { if (s.status === 'on') { stop(); ok(); } }); })]);
        go((await password) ? 'spare' : 'copying');
      } else {
        await changeCode(user!.id, code);
        say('Your new code is set.');
        go(null);
      }
    } catch (x) {
      setError(describeError(x));
      setBusy(false);
    }
  }
  const tooShort = own !== null && error.startsWith('Use at least');
  return (
    <form onSubmit={(e) => void next(e)} noValidate>
      <Tabs
        label="Which code"
        className="mb-3"
        items={[{ k: 'ours', label: 'Five words' }, { k: 'mine', label: 'My own' }]}
        value={mine ? 'mine' : 'ours'}
        onChange={(k) => { setMine(k === 'mine'); setSaved(false); setError(''); }}
      />
      {mine ? (
        <>
          <CodeField label="Your own code" value={typed} onChange={(v) => { setTyped(v); setError(''); }} error={tooShort ? error : undefined} />
          {tooShort ? null : <p className="m-0 mt-1.5 text-[15px] text-muted">A few words you’ll remember, {MIN_CODE} characters or more.</p>}
        </>
      ) : (
        <CodeBox code={given} />
      )}
      <P className="mt-3.5">You’ll need it to open your journal on another device. <b>We can’t get it back for you.</b></P>
      {start ? null : <P>The old code stops working.</P>}
      <Check label="I’ve saved my code" checked={saved} onChange={(e) => { setSaved(e.target.checked); setError(''); }} />
      {error && !tooShort ? <p role="alert" className="m-0 mt-2 font-bold text-rust"><span aria-hidden="true">✕ </span>{error}</p> : null}
      <Button type="submit" className="mt-4 w-full" disabled={busy}>{busy ? 'One moment…' : 'Continue'}</Button>
    </form>
  );
}

/** People who only ever sign in with Google or Apple have none. */
const hasPassword = async () => env.useMocks || (await authApi.identities().then((i) => i.has_password, () => false));

/** Once, while the copy is made (or later, from Settings): their password can open it too. */
function SpareKey({ first }: { first: boolean }) {
  const go = useCopySheet((s) => s.go);
  const user = useAuth((s) => s.user);
  const say = useToast((s) => s.say);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const on = () => go(first ? 'copying' : null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!user) return;
    if (!password) return setError('Type your password first.');
    setBusy(true);
    try {
      await keepSpare(user.id, password);
      if (!first) say('Your password opens it too.');
      on();
    } catch (x) {
      setError(isApiError(x) && x.code === 'invalid_credentials' ? 'That’s not your password.' : describeError(x));
      setBusy(false);
    }
  }
  return (
    <form onSubmit={(e) => void submit(e)} noValidate>
      <P>Your Niamind password can open your journal too. We don’t keep it.</P>
      <PasswordField label="Your Niamind password" autoComplete="current-password" value={password} onChange={(e) => { setPassword(e.target.value); setError(''); }} error={error} />
      <Two>
        <Button variant="secondary" onClick={on}>{first ? 'Skip' : 'Not now'}</Button>
        <Button type="submit" disabled={busy}>{busy ? 'One moment…' : 'Continue'}</Button>
      </Two>
    </form>
  );
}

/** The code is lost: in with the password, and the code is shown again once the journal is open. */
function ByPassword() {
  const { go, then } = useCopySheet();
  const user = useAuth((s) => s.user);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!user) return;
    if (!password) return setError('Type your password first.');
    setBusy(true);
    try {
      if (await openCopy(user.id, password, 'password')) return go('copying', () => go('see', then ?? undefined));
      setError('That password doesn’t open it.');
    } catch (x) {
      setError(describeError(x));
    }
    setBusy(false);
  }
  return (
    <form onSubmit={(e) => void submit(e)} noValidate>
      <PasswordField label="Your Niamind password" autoComplete="current-password" value={password} onChange={(e) => { setPassword(e.target.value); setError(''); }} error={error} />
      <Button type="submit" className="mt-4 w-full" disabled={busy}>{busy ? 'Opening…' : 'Open'}</Button>
      <LinkButton onClick={() => go('nocode')}>That doesn’t work</LinkButton>
    </form>
  );
}

function Copying() {
  const { go, then } = useCopySheet();
  const user = useAuth((s) => s.user);
  const { progress, problem, busy, at } = useJournalCopy();
  const pct = progress ? Math.round((progress.done / Math.max(1, progress.total)) * 100) : busy || problem ? 0 : 100;
  const doing = !progress ? 'One moment…' : progress.what === 'recordings' ? `Recordings, ${Math.min(progress.done + 1, progress.total)} of ${progress.total}` : 'Pages, notes and to-dos';
  if (!busy && !problem && at !== null)
    return (
      <>
        <P><span role="status">Everything’s here, and new writing is copied as you go.</span></P>
        <Button className="w-full" onClick={() => { go(null); then?.(); }}>{then ? 'Next' : 'Done'}</Button>
      </>
    );
  return (
    <>
      <div role="progressbar" aria-label="Copying your journal" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-valuetext={doing} className="h-3.5 overflow-hidden rounded-full border-[1.5px] border-ink bg-paper">
        <div className="h-full bg-teal transition-[width] motion-reduce:transition-none" style={{ width: `${pct}%` }} />
      </div>
      {problem && !busy ? (
        <>
          <P className="mt-3"><span role="status">{pausedLine(problem)}</span></P>
          <Two>
            <Button variant="secondary" onClick={() => go(null)}>Close</Button>
            <Button onClick={() => user && void syncJournal(user.id)}>Try again</Button>
          </Two>
        </>
      ) : (
        <>
          <P className="mt-3">{doing}</P>
          {then ? null : <LinkButton onClick={() => go(null)}>Carry on in the background</LinkButton>}
        </>
      )}
    </>
  );
}

export function pausedLine(problem: 'offline' | 'full' | 'failed'): string {
  if (problem === 'full') return 'There’s no room left in your copy. Everything is still on this device.';
  if (problem === 'failed') return 'Something went wrong. Nothing is lost, and we’ll keep trying.';
  return navigator.onLine === false ? 'You’re offline. Nothing is lost, and it will carry on when you’re back.' : 'We can’t reach Niamind right now. Nothing is lost, and we’ll keep trying.';
}

function Open({ merge }: { merge: boolean }) {
  const go = useCopySheet((s) => s.go);
  const user = useAuth((s) => s.user);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (!user) return null;
  if (merge)
    return (
      <>
        <P>There’s already writing in this browser. It will be added to <b className="[overflow-wrap:anywhere]">@{user.handle}</b>’s journal.</P>
        <P>If you share this phone or computer, check it’s all yours.</P>
        <Two>
          <Button variant="secondary" onClick={() => go(null)}>Not now</Button>
          <Button onClick={() => go('open')}>It’s mine</Button>
        </Two>
      </>
    );
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!tidyCode(code)) return setError('Type your code first.');
    setBusy(true);
    setError('');
    try {
      if (await openCopy(user!.id, code.replace(/^.*journal code:\s*/is, ''))) return go('copying');
      setError(useJournalCopy.getState().status === 'off' ? 'There’s no copy in your account any more.' : 'That code doesn’t open it. Check each word.');
    } catch (x) {
      setError(describeError(x));
    }
    setBusy(false);
  }
  return (
    <form onSubmit={(e) => void submit(e)} noValidate>
      <CodeField label="Your journal code" value={code} onChange={(v) => { setCode(v); setError(''); }} error={error} />
      {typeof navigator.clipboard?.readText === 'function' ? (
        // "My Niamind journal code: …" is how it's saved or sent, so just the code is kept
        <Button variant="secondary" className="mt-3" onClick={() => void navigator.clipboard.readText().then((t) => { setCode(t.replace(/^.*journal code:\s*/is, '').trim()); setError(''); }, () => {})}>Paste</Button>
      ) : null}
      <Button type="submit" className="mt-4 w-full" disabled={busy}>{busy ? 'Opening…' : 'Open'}</Button>
      <LinkButton onClick={() => go(useJournalCopy.getState().spare ? 'password' : 'nocode')}>I don’t have my code</LinkButton>
    </form>
  );
}

function NoCode() {
  const go = useCopySheet((s) => s.go);
  return (
    <>
      <ol className="m-0 list-none p-0">
        {['Open Niamind where your journal still opens', 'Go to Settings, then Your journal', 'Tap See my code'].map((t, n) => (
          <li key={t} className="flex min-h-14 items-center gap-3.5 border-b-[1.5px] border-dashed border-line font-bold">
            <span aria-hidden="true" className="grid size-9 flex-none place-items-center rounded-xl border-[1.5px] border-ink bg-paper">{n + 1}</span>
            {t}
          </li>
        ))}
      </ol>
      <P className="mt-4">If it doesn’t open anywhere, the copy can’t be unlocked.</P>
      <Two>
        <Button variant="secondary" onClick={() => go('open')}>Back</Button>
        <Button variant="secondary" onClick={() => go('again')}>Start a new journal</Button>
      </Two>
    </>
  );
}

/** Deleting the copy: because the code is lost, or because they no longer want one. */
function useDelete(done: string) {
  const go = useCopySheet((s) => s.go);
  const user = useAuth((s) => s.user);
  const say = useToast((s) => s.say);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (!user) return;
    setBusy(true);
    try {
      await stopCopy(user.id);
      say(done);
      go(null);
    } catch (x) {
      say(describeError(x));
      setBusy(false);
    }
  };
  return { busy, run };
}

function StartAgain() {
  const go = useCopySheet((s) => s.go);
  const { busy, run } = useDelete('The locked copy is deleted.');
  return (
    <>
      <P>This deletes the locked copy for good. Anything written on a device that already has it stays there.</P>
      <Two>
        <Button variant="secondary" onClick={() => go('nocode')}>Back</Button>
        <Button className={DANGER} disabled={busy} onClick={() => void run()}>Delete the copy</Button>
      </Two>
    </>
  );
}

function Stop() {
  const go = useCopySheet((s) => s.go);
  const { busy, run } = useDelete('The copy is deleted. Your journal is still here.');
  return (
    <>
      <P>The copy in your account is deleted. Your journal stays here, and on any other device that already has it.</P>
      <Two>
        <Button variant="secondary" onClick={() => go(null)}>Keep it</Button>
        <Button className={DANGER} disabled={busy} onClick={() => void run()}>Stop</Button>
      </Two>
    </>
  );
}

function SeeCode() {
  const user = useAuth((s) => s.user);
  const { go, then } = useCopySheet();
  const [code, setCode] = useState<string | null>(null);
  useEffect(() => {
    if (user) void seeCode(user.id).then(setCode);
  }, [user]);
  if (!code) return null;
  return (
    <>
      <CodeBox code={code} />
      <Button className="mt-4 w-full" onClick={() => { go(null); then?.(); }}>Done</Button>
    </>
  );
}
