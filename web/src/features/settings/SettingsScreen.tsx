import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useRouter } from '@tanstack/react-router';
import { Avatar, Button, PasswordField, Sheet, Switch, resetHints, useToast, PersonName } from '@/ui';
import { FaceMaker } from '@/features/face/FaceMaker';
import { myFace, useSaveFace } from '@/features/face/myFace';
import { authApi } from '@/data/api/auth';
import type { ApiUser, OAuthProviderId } from '@/data/api/dto';
import { DeleteAccount } from './DeleteAccount';
import { SignedInLine } from './SignedIn';
import { PartLine, TeamLine } from './Line';
import { SETTINGS_PARTS, type SettingsPart } from './parts';
import { BackIcon, CheckIcon } from '@/app/shell/icons';
import { confirmEmail } from '@/features/auth/ConfirmEmail';
import { describeError, fieldErrors } from '@/features/auth/messages';
import { useAuth } from '@/features/auth/store';
import { AppearanceCard } from '@/features/appearance/AppearanceCard';
import { useAppearance } from '@/features/appearance/appearance';
import { themeById } from '@/features/appearance/themes';
import { useJournal } from '@/data/journal/keeper';
import { LetterTestingCard } from './LetterTestingCard';
import { LockCard } from '@/features/journal/JournalLock';
import { PushCard } from '@/features/push/PushCard';
import { usePush } from '@/data/push/push';
import { BlockedCard, useBlocked } from '@/features/safety/BlockedCard';
import { InterestsLine } from '@/features/interests/InterestsLine';
import { env } from '@/lib/env';

function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="mt-5 rounded-[22px] border-[1.5px] border-ink bg-paper p-4">
      {title ? <h2 className="m-0 font-display text-[20px] font-bold tracking-tight">{title}</h2> : null}
      {children}
    </section>
  );
}

const back = '-ml-2 grid size-11 flex-none place-items-center text-ink';

/** One short list: each line says how it's set, and opens its own page (or sheet). */
export function SettingsScreen({ part }: { part?: SettingsPart }) {
  const user = useAuth((s) => s.user);
  useEffect(() => {
    document.querySelector('main')?.scrollTo?.({ top: 0 });
  }, [part]);
  if (!user) return null;
  return (
    <div className="pb-6">
      <header className="flex items-center gap-1.5 pt-2">
        {part ? (
          <Link to="/settings" search={{}} aria-label="Back to settings" className={back}>
            <BackIcon />
          </Link>
        ) : (
          <Link to="/profile" aria-label="Back to your profile" className={back}>
            <BackIcon />
          </Link>
        )}
        <h1 className="m-0 font-display text-2xl font-bold tracking-tight">
          {part ? SETTINGS_PARTS[part] : 'Settings'}
        </h1>
      </header>
      {part ? <Part part={part} /> : <All user={user} />}
    </div>
  );
}

function Part({ part }: { part: SettingsPart }) {
  switch (part) {
    case 'look':
      return <AppearanceCard />;
    case 'journal':
      return (
        <Card>
          <LockCard />
        </Card>
      );
    case 'notifications':
      return (
        <Card>
          <PushCard />
        </Card>
      );
    case 'blocked':
      return <BlockedCard />;
    case 'password':
      return (
        <>
          <SignInMethods />
          <ChangePassword />
        </>
      );
  }
}

function All({ user }: { user: ApiUser }) {
  const router = useRouter();
  const signOut = useAuth((s) => s.signOut);
  const say = useToast((x) => x.say);
  const [leaving, setLeaving] = useState(false);
  const push = usePush();
  const journal = useJournal();
  const theme = useAppearance((s) => s.theme);
  const { data: blocked = [] } = useBlocked();
  return (
    <>
      <Card title="You">
        <div className="mt-2 flex items-center gap-3">
          <Avatar a={myFace(user)} size={64} label="Your face" />
          <div className="min-w-0">
            <p className="m-0 font-bold">
              <PersonName p={{ name: user.display_name, avatar: myFace(user) }} />
            </p>
            <p className="m-0 text-muted">@{user.handle}</p>
            <p className="m-0 flex items-center gap-1.5 text-muted" title={user.email}>
              <span className="min-w-0 truncate">{user.email}</span>
              {user.email_verified ? (
                <span role="img" aria-label="Email confirmed" title="Confirmed" className="flex-none text-link">
                  <CheckIcon />
                </span>
              ) : null}
            </p>
          </div>
        </div>
        {user.profile.avatar?.ours ? null : <ChangeFace />}
        {user.email_verified ? null : (
          <Button variant="secondary" className="mt-3" onClick={() => void confirmEmail()}>
            Confirm your email
          </Button>
        )}
      </Card>
      <div className="mt-5 rounded-[22px] border-[1.5px] border-ink bg-paper px-4 py-1 [&>*:last-child]:border-b-0">
        {user.is_staff ? <TeamLine /> : null}
        <PartLine part="look" label="Look and feel" value={themeById(theme).name} />
        <InterestsLine />
        <PartLine
          part="journal"
          label="Your journal"
          value={journal.lock ? 'Locked' : journal.status === 'ready' ? 'No lock' : ''}
        />
        {push.key ? ( // only when the server can send them
          <PartLine part="notifications" label="Notifications" value={push.on ? 'On' : 'Off'} />
        ) : null}
        <SharingLine />
        {blocked.length ? <PartLine part="blocked" label="Blocked people" value={blocked.length} /> : null}
        <PartLine part="password" label="Password" />
        <SignedInLine />
        <button
          type="button"
          onClick={() => {
            resetHints();
            say('Tips will show once more.');
          }}
          className="flex min-h-14 w-full items-center bg-transparent p-0 text-left font-bold text-ink"
        >
          Show tips again
        </button>
      </div>
      <LetterTestingCard />
      <div className="mt-5 flex flex-wrap items-center justify-between gap-x-5 gap-y-1">
        <Button
          variant="secondary"
          disabled={leaving}
          onClick={() => {
            setLeaving(true);
            void signOut().then(() => router.history.push('/auth/login'));
          }}
        >
          Sign out
        </Button>
        <DeleteAccount />
      </div>
    </>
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
      <Link to="/profile" className="ml-4 mt-3 inline-flex min-h-11 items-center text-[15px] font-bold text-link">
        Your profile
      </Link>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Make your face"
        size="full"
        footer={
          <div className="flex gap-3">
            <Button variant="quiet" onClick={() => setOpen(false)}>
              Cancel
            </Button>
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

function SignInMethods() {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  // In mock mode there is no server to ask; the card stays hidden.
  const providers = useQuery({
    queryKey: ['oauth-providers'],
    queryFn: authApi.providers,
    retry: false,
    enabled: !env.useMocks,
  });
  const ids = useQuery({
    queryKey: ['me', 'identities'],
    queryFn: authApi.identities,
    retry: false,
    enabled: !env.useMocks,
  });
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
                <Button
                  variant="secondary"
                  disabled={methods < 2 || unlink.isPending}
                  title={methods < 2 ? 'This is your only way in' : undefined}
                  onClick={() => (setError(null), unlink.mutate(p.id))}
                >
                  Disconnect
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  disabled={link.isPending}
                  onClick={() => (setError(null), link.mutate(p.id))}
                >
                  Connect
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {error ? (
        <p role="alert" className="m-0 mt-2 text-sm font-semibold text-rust">
          {error}
        </p>
      ) : null}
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
      <Card>
        <p className="m-0 mt-1 text-muted">
          You sign in with Google or Apple. To add a password, sign out and use &quot;Forgot your password?&quot; on the
          sign-in screen.
        </p>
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
        <PasswordField
          label="Current password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
        />
        <PasswordField
          label="New password"
          autoComplete="new-password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          hint="At least 10 characters."
          error={fields.new_password}
        />
        {error ? (
          <p role="alert" className="m-0 mt-3 text-sm font-semibold text-rust">
            {error}
          </p>
        ) : null}
        <Button type="submit" className="mt-4" disabled={change.isPending || !current || !next}>
          {change.isPending ? 'Saving…' : 'Change password'}
        </Button>
      </form>
    </Card>
  );
}

/** Whether others may share your posts, to a friend or outside Niamind (each post can still say no in its ⋮). */
function SharingLine() {
  const user = useAuth((s) => s.user);
  const setUser = useAuth((s) => s.setUser);
  const say = useToast((x) => x.say);
  const [busy, setBusy] = useState(false);
  if (!user) return null;
  const on = user.profile.posts_shareable ?? true;
  const flip = async (next: boolean) => {
    setBusy(true);
    try {
      setUser(
        env.useMocks
          ? { ...user, profile: { ...user.profile, posts_shareable: next } }
          : await authApi.updateProfile({ posts_shareable: next }),
      );
    } catch {
      say('That did not work. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="-mx-1 flex min-h-14 items-center border-b border-dashed border-line">
      <Switch on={on} disabled={busy} onChange={(v) => void flip(v)} label="Let people share my posts" />
    </div>
  );
}
