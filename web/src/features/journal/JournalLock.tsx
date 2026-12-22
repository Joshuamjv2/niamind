import { useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { authApi } from '@/data/api/auth';
import { journalApi } from '@/data/api/journal';
import { isApiError } from '@/data/http/errors';
import { forgotLock, lockNow, openLock, putLock, takeLockOff, useJournal } from '@/data/journal/keeper';
import { describeError } from '@/features/auth/messages';
import { Button, CodeBoxes, PasswordField, Sheet, Switch, useToast } from '@/ui';
import { useLockSheet, type LockStep } from './lockStore';

const quiet = 'min-h-11 bg-transparent px-3 text-[16px] font-bold text-link';
const wrong = (e: unknown) =>
  isApiError(e) && e.code === 'wrong_word' ? 'That isn’t it. Try again.' : describeError(e);

/** A closed book with a padlock on it. */
function LockedBook({ size }: { size: number }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 64 80"
      width={size * 0.8}
      height={size}
      fill="none"
      stroke="var(--color-ink)"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="mx-auto block"
    >
      <rect x="3" y="3" width="58" height="74" rx="7" fill="var(--color-butter)" />
      <path d="M14 3v74M30 40v-6a8 8 0 0 1 16 0v6" />
      <rect x="25" y="40" width="26" height="20" rx="4" fill="var(--color-mustard)" />
      <path d="M38 48v4" />
    </svg>
  );
}

/** The padlock at the top of the journal: put a lock on, or close it (and change it, or take it off). */
export function LockButton() {
  const { status, lock } = useJournal();
  const go = useLockSheet((s) => s.go);
  if (status !== 'ready') return null;
  return (
    <button
      type="button"
      onClick={() => go(lock ? 'menu' : 'choose')}
      className="ml-auto inline-flex min-h-11 flex-none items-center gap-1.5 rounded-full border-[1.5px] border-ink bg-paper px-3.5 text-[15px] font-bold text-ink"
    >
      <svg
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="5" y="11" width="14" height="10" rx="2.5" fill={lock ? 'var(--color-mustard)' : 'none'} />
        <path d={lock ? 'M8 11V7a4 4 0 0 1 8 0v4' : 'M8 11V7a4 4 0 0 1 7.6-1.8'} />
      </svg>
      Lock
    </button>
  );
}

export function OpenLock({ onOpen }: { onOpen?: () => void }) {
  const go = useLockSheet((s) => s.go);
  const [word, setWord] = useState('');
  const open = useMutation({ mutationFn: () => openLock(word), onSuccess: onOpen, onError: () => setWord('') });
  return (
    <form
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (word) open.mutate();
      }}
    >
      <PasswordField
        label="Your lock"
        autoComplete="off"
        value={word}
        onChange={(e) => setWord(e.target.value)}
        error={open.isError && !word ? wrong(open.error) : undefined}
      />
      <Button type="submit" className="mt-4 w-full" disabled={!word || open.isPending}>
        {open.isPending ? 'Opening…' : 'Open'}
      </Button>
      <button type="button" className={`${quiet} mx-auto mt-2 block`} onClick={() => go('forgot')}>
        Forgot it?
      </button>
    </form>
  );
}

/** What there is of the journal while it's locked. */
export function LockedJournal() {
  return (
    <div className="mx-auto max-w-[340px] pt-14">
      <LockedBook size={96} />
      <div className="mt-6">
        <OpenLock />
      </div>
    </div>
  );
}

export function LockedOnHome() {
  return (
    <div className="rounded-[22px] border-[1.5px] border-ink bg-paper p-4 shadow-[3px_3px_0_var(--color-shadow)]">
      <LockedBook size={64} />
      <Link
        to="/journal"
        className="nm-press mt-4 flex min-h-12 items-center justify-center gap-2 rounded-full border-[1.5px] border-ink bg-teal px-4 text-[16px] font-bold text-white no-underline shadow-[2px_2px_0_var(--color-shadow)]"
      >
        Open your journal
        <span aria-hidden="true">→</span>
      </Link>
    </div>
  );
}

/** Settings: the same lock. */
export function LockCard() {
  const { status, lock } = useJournal();
  const go = useLockSheet((s) => s.go);
  const say = useToast((s) => s.say);
  const off = useMutation({
    mutationFn: takeLockOff,
    onSuccess: () => say('Your journal has no lock now.'),
    onError: (e) => say(describeError(e)),
  });
  return (
    <div className="mt-2">
      <Switch
        label="Lock my journal"
        on={lock}
        disabled={off.isPending || !['ready', 'locked'].includes(status)}
        onChange={(on) => (status === 'locked' ? go('open') : on ? go('choose') : off.mutate())}
      />
      {lock ? (
        <button
          type="button"
          className="min-h-11 bg-transparent px-1 text-[15px] font-bold text-link"
          onClick={() => go(status === 'locked' ? 'open' : 'change')}
        >
          {status === 'locked' ? 'Open your journal' : 'Change it'}
        </button>
      ) : null}
    </div>
  );
}

const TITLES: Record<LockStep, string> = {
  choose: 'Choose your lock',
  change: 'Change your lock',
  menu: 'Your journal’s lock',
  open: 'Open your journal',
  forgot: 'Forgot your lock?',
  code: 'Check your email',
};

export function LockSheet() {
  const { step, go } = useLockSheet();
  return (
    <Sheet open={!!step} onClose={() => go(null)} title={step ? TITLES[step] : ''}>
      {step ? <Step key={step} step={step} /> : null}
    </Sheet>
  );
}

function Step({ step }: { step: LockStep }) {
  const go = useLockSheet((s) => s.go);
  switch (step) {
    case 'choose':
    case 'change':
      return <Choose first={step === 'choose'} />;
    case 'menu':
      return <Menu />;
    case 'open':
      return <OpenLock onOpen={() => go(null)} />;
    case 'forgot':
      return <Forgot />;
    case 'code':
      return <Code />;
  }
}

function Choose({ first }: { first: boolean }) {
  const go = useLockSheet((s) => s.go);
  const say = useToast((s) => s.say);
  const [word, setWord] = useState('');
  const put = useMutation({
    mutationFn: () => putLock(word),
    onSuccess: () => {
      go(null);
      say(first ? 'Locked. It closes when you’ve been away a few minutes.' : 'Your lock is changed.');
    },
  });
  return (
    <form
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (word.length >= 4) put.mutate();
      }}
    >
      <PasswordField
        label="Something easy to remember"
        autoComplete="off"
        autoFocus
        maxLength={100}
        value={word}
        onChange={(e) => setWord(e.target.value)}
        error={put.isError ? describeError(put.error) : undefined}
      />
      <p className="m-0 mt-2 px-1 text-[15px] text-muted">4 characters or more</p>
      <Button type="submit" className="mt-4 w-full" disabled={word.length < 4 || put.isPending}>
        {first ? 'Lock my journal' : 'Change it'}
      </Button>
    </form>
  );
}

function Menu() {
  const go = useLockSheet((s) => s.go);
  const say = useToast((s) => s.say);
  const off = useMutation({
    mutationFn: takeLockOff,
    onSuccess: () => {
      go(null);
      say('Your journal has no lock now.');
    },
    onError: (e) => say(describeError(e)),
  });
  return (
    <div className="flex flex-col gap-3 pt-2">
      <Button
        onClick={() => {
          go(null);
          void lockNow();
        }}
      >
        Close it now
      </Button>
      <Button variant="secondary" onClick={() => go('change')}>
        Change the lock
      </Button>
      <Button variant="secondary" disabled={off.isPending} onClick={() => off.mutate()}>
        Take the lock off
      </Button>
    </div>
  );
}

const useForgot = () => {
  const go = useLockSheet((s) => s.go);
  const say = useToast((s) => s.say);
  return useMutation({
    mutationFn: forgotLock,
    onSuccess: () => {
      go(null);
      say('The lock is off. Everything is still there.');
    },
  });
};

function Forgot() {
  const go = useLockSheet((s) => s.go);
  const ids = useQuery({ queryKey: ['me', 'identities'], queryFn: authApi.identities, retry: false });
  const [password, setPassword] = useState('');
  const forgot = useForgot();
  const email = useMutation({ mutationFn: () => journalApi.forgotCode(), onSuccess: () => go('code') });
  const error = forgot.error ?? email.error;
  const noPassword = ids.data?.has_password === false;
  return (
    <form
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (password) forgot.mutate({ password });
      }}
    >
      {noPassword ? null : (
        <>
          <PasswordField
            label="Your Niamind password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Button type="submit" className="mt-4 w-full" disabled={!password || forgot.isPending}>
            Take the lock off
          </Button>
        </>
      )}
      {noPassword ? (
        <Button className="mt-2 w-full" disabled={email.isPending} onClick={() => email.mutate()}>
          Email me a code
        </Button>
      ) : (
        <button
          type="button"
          disabled={email.isPending}
          className={`${quiet} mx-auto mt-2 block`}
          onClick={() => email.mutate()}
        >
          Email me a code instead
        </button>
      )}
      {error ? (
        <p role="alert" className="m-0 mt-2 font-bold text-rust-deep">
          {describeError(error)}
        </p>
      ) : null}
    </form>
  );
}

function Code() {
  const [code, setCode] = useState('');
  const forgot = useForgot();
  return (
    <form
      noValidate
      className="pt-3"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (code.length === 6) forgot.mutate({ code });
      }}
    >
      <CodeBoxes label="The code from the email" autoFocus value={code} onChange={setCode} wrong={forgot.isError} />
      {forgot.isError ? (
        <p role="alert" className="m-0 mt-2 font-bold text-rust-deep">
          {describeError(forgot.error)}
        </p>
      ) : null}
      <Button type="submit" className="mt-5 w-full" disabled={code.length < 6 || forgot.isPending}>
        Take the lock off
      </Button>
    </form>
  );
}
