import { useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useRouter } from '@tanstack/react-router';
import { Avatar, Button, Field, PasswordField, Sheet, Switch, resetHints, useToast, PersonName } from '@/ui';
import { FaceMaker } from '@/features/face/FaceMaker';
import { myFace, useSaveFace } from '@/features/face/myFace';
import { authApi } from '@/data/api/auth';
import type { OAuthProviderId } from '@/data/api/dto';
import { describeError, fieldErrors } from '@/features/auth/messages';
import { useAuth } from '@/features/auth/store';
import { AppearanceCard } from '@/features/appearance/AppearanceCard';
import { LetterTestingCard } from './LetterTestingCard';
import { CopyCard } from '@/features/journalCopy/CopyCard';
import { keepSpare, useJournalCopy } from '@/data/journal/sync';
import { PushCard } from '@/features/push/PushCard';
import { usePush } from '@/data/push/push';
import { BlockedCard } from '@/features/safety/BlockedCard';
import { InterestsCard } from '@/features/interests/InterestsCard';
import { env } from '@/lib/env';

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-5 rounded-[22px] border-[1.5px] border-ink bg-paper p-4">
      <h2 className="m-0 font-display text-[20px] font-bold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

export function SettingsScreen() {
  const push = usePush((s) => !!s.key); // only when the server can send them
  const user = useAuth((s) => s.user);
  if (!user) return null;
  return (
    <div className="pb-6">
      <h1 className="m-0 mt-2 font-display md:flex md:min-h-12 md:items-center text-[25px] font-bold tracking-tight">Settings</h1>
      <Card title="You">
        <div className="mt-2 flex items-center gap-3">
          <Avatar a={myFace(user)} size={64} label="Your face" />
          <div className="min-w-0">
            <p className="m-0 font-bold"><PersonName p={{ name: user.display_name, avatar: myFace(user) }} /></p>
            <p className="m-0 text-muted">@{user.handle}</p>
            <p className="m-0 truncate text-muted" title={user.email}>{user.email}</p>
          </div>
        </div>
        {user.profile.avatar?.ours ? null : <ChangeFace />}
        {user.email_verified ? <p className="m-0 mt-2 text-sm font-bold text-link">Email confirmed</p> : <ConfirmEmail />}
      </Card>
      {user.is_staff ? (
        <Card title="The Niamind team">
          <p className="m-0 mt-1 text-[15px] leading-snug text-muted">Who’s on the team, and every space: start them, add photos, put people in charge.</p>
          <Link to="/team" className="nm-press mt-3 inline-flex min-h-11 items-center rounded-full border-[1.5px] border-ink bg-teal px-5 text-[15px] font-bold text-white shadow-[2px_2px_0_var(--color-shadow)]">
            Open the team page
          </Link>
        </Card>
      ) : null}
      <AppearanceCard />
      <InterestsCard />
      <Card title="Your journal"><CopyCard /></Card>
      {push ? <Card title="Notifications"><PushCard /></Card> : null}
      <SharingCard />
      <BlockedCard />
      <TipsCard />
      <LetterTestingCard />
      <SignInMethods />
      <ChangePassword />
      <SessionCard />
    </div>
  );
}

function ChangeFace() {
  const user = useAuth((s) => s.user);
  const say = useToast((s) => s.say);
  const save = useSaveFace();
  const [open, setOpen] = useState(false);
  const [face, setFace] = useState(() => myFace(user));
  const done = () =>
    save.mutate(face, {
      onSuccess: () => {
        setOpen(false);
        say('Saved. That’s you, everywhere on Niamind.');
      },
      onError: () => say('Could not save your face just now. Try again.'),
    });
  return (
    <>
      <Button
        variant="secondary"
        className="mt-3"
        onClick={() => {
          setFace(myFace(user));
          setOpen(true);
        }}
      >
        Change your face
      </Button>
      <Link to="/profile" className="ml-4 mt-3 inline-flex min-h-11 items-center text-[15px] font-bold text-link">Your profile</Link>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Make your face"
        size="full"
        footer={
          <div className="flex gap-3">
            <Button variant="quiet" onClick={() => setOpen(false)}>Cancel</Button>
            <Button className="flex-1" disabled={save.isPending} onClick={done}>
              {save.isPending ? 'Saving…' : 'Done'}
            </Button>
          </div>
        }
      >
        <FaceMaker value={face} onChange={setFace} />
      </Sheet>
    </>
  );
}

function ConfirmEmail() {
  const setUser = useAuth((s) => s.setUser);
  const say = useToast((s) => s.say);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: authApi.sendVerifyCode,
    onSuccess: () => setSent(true),
    onError: (e) => setError(describeError(e)),
  });
  const verify = useMutation({
    mutationFn: () => authApi.verifyEmail(code.trim()),
    onSuccess: (u) => {
      setUser(u);
      say('Email confirmed. Thank you!');
    },
    onError: (e) => setError(describeError(e)),
  });

  if (!sent) {
    return (
      <div className="mt-2">
        <p className="m-0 text-sm text-muted">Please confirm your email so you can get back in if you forget your password.</p>
        <Button variant="secondary" className="mt-2" disabled={send.isPending} onClick={() => (setError(null), send.mutate())}>
          {send.isPending ? 'Sending…' : 'Send me a code'}
        </Button>
        {error ? <p role="alert" className="m-0 mt-2 text-sm font-semibold text-rust">{error}</p> : null}
      </div>
    );
  }
  return (
    <form
      className="mt-2"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        setError(null);
        verify.mutate();
      }}
    >
      <Field label="6-digit code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} error={error ?? undefined} />
      <Button type="submit" className="mt-3" disabled={verify.isPending || code.length !== 6}>
        Confirm
      </Button>
    </form>
  );
}

function SignInMethods() {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  // In mock mode there is no server to ask; the card stays hidden.
  const providers = useQuery({ queryKey: ['oauth-providers'], queryFn: authApi.providers, retry: false, enabled: !env.useMocks });
  const ids = useQuery({ queryKey: ['me', 'identities'], queryFn: authApi.identities, retry: false, enabled: !env.useMocks });
  const [error, setError] = useState<string | null>(null);

  const unlink = useMutation({
    mutationFn: (id: OAuthProviderId) => authApi.unlink(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['me', 'identities'] });
      say('Disconnected.');
    },
    onError: (e) => setError(describeError(e)),
  });
  const link = useMutation({
    mutationFn: (id: OAuthProviderId) => authApi.link(id, '/settings'),
    onSuccess: ({ url }) => window.location.assign(url), // off to Google/Apple, then back to /auth/callback
    onError: (e) => setError(describeError(e)),
  });

  if (!providers.data?.length) return null;
  const linked = new Set(ids.data?.identities.map((i) => i.provider));
  const methods = (ids.data?.identities.length ?? 0) + (ids.data?.has_password ? 1 : 0);

  return (
    <Card title="Ways to sign in">
      <ul className="m-0 mt-2 list-none p-0">
        {providers.data.map((p) => {
          const isLinked = linked.has(p.id);
          const email = ids.data?.identities.find((i) => i.provider === p.id)?.email;
          return (
            <li key={p.id} className="flex min-h-12 items-center justify-between gap-3">
              <span>
                <span className="font-bold">{p.name}</span>
                {isLinked && email ? <span className="block text-sm text-muted">{email}</span> : null}
              </span>
              {isLinked ? (
                <Button variant="secondary" disabled={methods < 2 || unlink.isPending} title={methods < 2 ? 'This is your only way in' : undefined} onClick={() => (setError(null), unlink.mutate(p.id))}>
                  Disconnect
                </Button>
              ) : (
                <Button variant="secondary" disabled={link.isPending} onClick={() => (setError(null), link.mutate(p.id))}>
                  Connect
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {error ? <p role="alert" className="m-0 mt-2 text-sm font-semibold text-rust">{error}</p> : null}
    </Card>
  );
}

function ChangePassword() {
  const accept = useAuth((s) => s.acceptSession);
  const say = useToast((s) => s.say);
  const ids = useQuery({ queryKey: ['me', 'identities'], queryFn: authApi.identities, retry: false });
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const change = useMutation({
    mutationFn: () => authApi.changePassword({ current_password: current, new_password: next }),
    onSuccess: (auth) => {
      accept(auth); // this device stays signed in; every other one is signed out
      // the old password no longer opens the journal's copy: let the new one, if that was how they had it
      if (useJournalCopy.getState().spare) void keepSpare(auth.user.id, next).catch(() => {});
      setCurrent('');
      setNext('');
      say('Password changed. Other devices were signed out.');
    },
    onError: (e) => {
      setFields(fieldErrors(e));
      setError(Object.keys(fieldErrors(e)).length ? null : describeError(e));
    },
  });

  if (ids.data && !ids.data.has_password) {
    return (
      <Card title="Password">
        <p className="m-0 mt-1 text-muted">You sign in with Google or Apple. To add a password, sign out and use &quot;Forgot your password?&quot; on the sign-in screen.</p>
      </Card>
    );
  }
  return (
    <Card title="Change password">
      <form
        noValidate
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          setError(null);
          setFields({});
          change.mutate();
        }}
      >
        <PasswordField label="Current password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        <PasswordField label="New password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} hint="At least 10 characters." error={fields.new_password} />
        {error ? <p role="alert" className="m-0 mt-3 text-sm font-semibold text-rust">{error}</p> : null}
        <Button type="submit" className="mt-4" disabled={change.isPending || !current || !next}>
          {change.isPending ? 'Saving…' : 'Change password'}
        </Button>
      </form>
    </Card>
  );
}

function SessionCard() {
  const router = useRouter();
  const signOut = useAuth((s) => s.signOut);
  const everywhere = useAuth((s) => s.signOutEverywhere);
  const say = useToast((s) => s.say);
  const [busy, setBusy] = useState(false);

  async function out(all: boolean) {
    setBusy(true);
    try {
      await (all ? everywhere() : signOut());
      router.history.push('/auth/login');
    } catch (e) {
      say(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Sign out">
      <div className="mt-3 flex flex-wrap gap-3">
        <Button variant="secondary" disabled={busy} onClick={() => out(false)}>
          Sign out here
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => out(true)}>
          Sign out everywhere
        </Button>
      </div>
      <p className="m-0 mt-3 text-sm text-muted">Your journal and notes stay on this phone either way.</p>
    </Card>
  );
}

/** Whether others may share your posts, to a friend or outside Niamind (each post can still say no in its ⋮). */
function SharingCard() {
  const user = useAuth((s) => s.user);
  const setUser = useAuth((s) => s.setUser);
  const say = useToast((x) => x.say);
  const [busy, setBusy] = useState(false);
  if (!user) return null;
  const on = user.profile.posts_shareable ?? true;
  const flip = async (next: boolean) => {
    setBusy(true);
    try {
      setUser(env.useMocks ? { ...user, profile: { ...user.profile, posts_shareable: next } } : await authApi.updateProfile({ posts_shareable: next }));
    } catch {
      say('That did not work. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Sharing">
      <div className="mt-2">
        <Switch on={on} disabled={busy} onChange={(v) => void flip(v)} label="Let people share my posts" />
      </div>
    </Card>
  );
}

/** Tips show once each. This brings them all back. */
function TipsCard() {
  const say = useToast((x) => x.say);
  return (
    <Card title="Tips">
      <div className="mt-3">
        <Button variant="secondary" onClick={() => { resetHints(); say('Tips will show once more.'); }}>Show tips again</Button>
      </div>
    </Card>
  );
}
