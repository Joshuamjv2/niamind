import { useState, type FormEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { api } from '@/data/api';
import { authApi } from '@/data/api/auth';
import { flush } from '@/data/journal/keeper';
import { useCreate } from '@/features/create/createStore';
import { describeError } from '@/features/auth/messages';
import { useAuth } from '@/features/auth/store';
import { env } from '@/lib/env';
import { fullDay } from '@/lib/fullDay';
import { Button, PasswordField, Sheet, useToast } from '@/ui';

/** At the very foot of Settings: a quiet line, and everything it means before it happens. */
export function DeleteAccount() {
  const user = useAuth((s) => s.user);
  const [open, setOpen] = useState(false);
  if (!user || user.is_staff || env.useMocks) return null; // the team comes off the team first
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="mt-4 inline-flex min-h-11 items-center bg-transparent p-0 text-[15px] font-bold text-rust-deep"
      >
        Delete account
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Delete your account?">
        <Form close={() => setOpen(false)} />
      </Sheet>
    </>
  );
}

function Line({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li className="border-b border-dashed border-line py-3 last:border-b-0">
      <span className="block font-bold leading-tight">{title}</span>
      <span className="mt-0.5 block text-sm text-muted">{children}</span>
    </li>
  );
}

function Form({ close }: { close: () => void }) {
  const router = useRouter();
  const say = useToast((s) => s.say);
  const signOut = useAuth((s) => s.signOut);
  const editSpace = useCreate((s) => s.editSpace);
  const { data: alone = [] } = useQuery({ queryKey: ['me', 'only-keeper'], queryFn: authApi.onlyKeeperOf });
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const choose = async (id: string) => {
    try {
      const space = await api.space(id);
      close();
      editSpace(space); // its keepers are there
    } catch (e) {
      setError(describeError(e));
    }
  };

  const go = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !password) return;
    setBusy(true);
    setError(null);
    try {
      // what's still being written in the journal, in case they come back
      await Promise.race([flush(), new Promise((ok) => setTimeout(ok, 2000))]);
      const { goes_at } = await authApi.deleteAccount(password);
      await signOut();
      say(`Your account goes on ${fullDay(goes_at)}.`);
      router.history.push('/auth/login');
    } catch (err) {
      setError(describeError(err));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(e) => void go(e)} noValidate>
      <ul className="m-0 list-none p-0">
        <Line title="Goes with you">Posts, journal, letters, photos and friends</Line>
        <Line title="Stays, without your name">Spaces you started</Line>
        {alone.map((s) => (
          <Line key={s.id} title={`${s.title} needs a keeper`}>
            You’re the only one.{' '}
            <button
              type="button"
              aria-label={`Choose someone for ${s.title}`}
              onClick={() => void choose(s.id)}
              className="-my-3 inline-flex min-h-11 items-center bg-transparent p-0 font-bold text-link"
            >
              Choose someone
            </button>
          </Line>
        ))}
        <Line title="Seven days to change your mind">Hidden from everyone until then</Line>
      </ul>
      <PasswordField
        label="Password"
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      {error ? (
        <p role="alert" className="m-0 mt-3 text-sm font-semibold text-rust">
          {error}
        </p>
      ) : null}
      <div className="mt-4 flex gap-2">
        <Button variant="quiet" className="!text-ink" onClick={close}>
          Keep it
        </Button>
        <Button type="submit" className="flex-1 enabled:!bg-rust-deep" disabled={busy || !password}>
          {busy ? 'Deleting…' : 'Delete account'}
        </Button>
      </div>
    </form>
  );
}
