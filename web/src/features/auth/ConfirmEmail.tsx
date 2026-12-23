import { useEffect, useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { create } from 'zustand';
import { authApi } from '@/data/api/auth';
import { setConfirmAsker } from '@/data/http/confirmFirst';
import { Button, CodeBoxes, Field, Sheet, useToast } from '@/ui';
import { describeError, fieldErrors } from './messages';
import { useAuth } from './store';

type State = { open: boolean; button: string; title: string; done: (ok: boolean) => void };
const CLOSED: State = { open: false, button: '', title: '', done: () => undefined };
const useConfirm = create<State>(() => CLOSED);

const askFor = (title: string, button: string) =>
  new Promise<boolean>((resolve) => {
    useConfirm.setState({ open: true, title, button, done: (ok) => (useConfirm.setState(CLOSED), resolve(ok)) });
  });
/** From Settings, with nothing waiting for it. */
export const confirmEmail = () => askFor('Confirm your email', 'Confirm');

/** What goes through by itself once it's confirmed. */
function buttonFor(path: string): string {
  if (/^\/v1\/posts$/.test(path)) return 'Confirm and post';
  if (/\/(comments|messages|letters|send|voice)\b/.test(path)) return 'Confirm and send';
  return 'Confirm';
}

export function ConfirmEmailSheet() {
  const { open, title, button, done } = useConfirm();
  useEffect(() => {
    setConfirmAsker((path) => askFor('Confirm your email first', buttonFor(path)));
    return () => {
      setConfirmAsker(null);
      useConfirm.getState().done(false);
    };
  }, []);
  const [wrong, setWrong] = useState(false);
  const close = () => {
    setWrong(false);
    done(false);
  };
  return (
    <Sheet open={open} onClose={close} title={wrong ? 'Your email' : title}>
      {!open ? null : wrong ? (
        <OtherAddress done={() => setWrong(false)} />
      ) : (
        <Digits button={button} done={() => done(true)} wrong={() => setWrong(true)} />
      )}
    </Sheet>
  );
}

const small = 'min-h-11 bg-transparent px-1 font-bold text-link disabled:opacity-50';

function Digits({ button, done, wrong }: { button: string; done: () => void; wrong: () => void }) {
  const email = useAuth((s) => s.user?.email);
  const setUser = useAuth((s) => s.setUser);
  const say = useToast((s) => s.say);
  const [code, setCode] = useState('');
  const send = useMutation({ mutationFn: (again: boolean) => authApi.sendVerifyCode(!again) });
  const { mutate: sendCode } = send;
  // the one from signing up is used if it still works; otherwise a new one goes out now
  useEffect(() => sendCode(false), [sendCode]);
  const verify = useMutation({
    mutationFn: () => authApi.verifyEmail(code),
    onSuccess: (user) => {
      setUser(user);
      done();
    },
    onError: () => setCode(''),
  });
  const error = verify.error ?? send.error;
  return (
    <form
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (code.length === 6 && !verify.isPending) verify.mutate();
      }}
    >
      <p className="m-0 mb-4 text-[16px] leading-snug [overflow-wrap:anywhere]">
        We sent 6 digits to <b>{email}</b>
      </p>
      <CodeBoxes
        label="The 6 digits from the email"
        autoFocus
        value={code}
        onChange={setCode}
        wrong={verify.isError && !code}
      />
      {error && !code ? (
        <p role="alert" className="m-0 mt-2 font-bold text-rust-deep">
          {describeError(error)}
        </p>
      ) : null}
      <Button type="submit" className="mt-5 w-full" disabled={code.length < 6 || verify.isPending}>
        {button}
      </Button>
      <div className="mt-2 flex justify-between gap-3">
        <button
          type="button"
          className={small}
          disabled={send.isPending}
          onClick={() => {
            verify.reset();
            setCode('');
            send.mutate(true, { onSuccess: () => say('A new one is on its way.') });
          }}
        >
          Send it again
        </button>
        <button type="button" className={small} onClick={wrong}>
          Wrong email?
        </button>
      </div>
    </form>
  );
}

function OtherAddress({ done }: { done: () => void }) {
  const user = useAuth((s) => s.user);
  const setUser = useAuth((s) => s.setUser);
  const [email, setEmail] = useState(user?.email ?? '');
  const change = useMutation({
    mutationFn: () => authApi.correctEmail(email.trim()),
    onSuccess: (u) => {
      setUser(u);
      done();
    },
  });
  return (
    <form
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (email.trim() === user?.email) done();
        else change.mutate();
      }}
    >
      <Field
        label="Email"
        type="email"
        inputMode="email"
        autoComplete="email"
        autoCapitalize="none"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        error={change.isError ? (fieldErrors(change.error).email ?? describeError(change.error)) : undefined}
      />
      <Button type="submit" className="mt-4 w-full" disabled={!email.includes('@') || change.isPending}>
        Send the digits here
      </Button>
    </form>
  );
}
