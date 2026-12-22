import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { twoStepApi } from '@/data/api/twoStep';
import { CodeForm } from '@/features/twoStep/CodeForm';
import { MyTwoStep } from '@/features/twoStep/MyTwoStep';
import { TeamGate } from '@/features/twoStep/TeamGate';
import { TeamWatch } from './TeamWatch';
import { TeamReports } from './TeamReports';
import { TeamTopics } from './TeamTopics';
import { TeamAccounts } from './TeamAccounts';
import { TeamOwn } from './TeamOwn';
import { adminApi, type AdminSpace, type AppLimit, type TeamMember } from '@/data/api/admin';
import { authApi } from '@/data/api/auth';
import { BackIcon } from '@/app/shell/icons';
import { useAuth } from '@/features/auth/store';
import { useCreate } from '@/features/create/createStore';
import { describeError } from '@/features/auth/messages';
import { spaceError } from '@/features/spaces/messages';
import { SpaceBadge } from '@/features/spaces/SpaceBadge';
import { Button, Sheet, useToast, TypeToConfirm } from '@/ui';

/**
 * The Niamind team's page: who is on the team, and every space, open and forming. Start spaces that open
 * straight away, edit or delete any of them, and put people in charge of one (its keepers). Only the team
 * sees this. The command line is only for the first team member, or if nobody on the team can sign in.
 */
export function TeamScreen() {
  const staff = useAuth((s) => !!s.user?.is_staff);
  if (!staff) return <Navigate to="/" />;
  return (
    <div className="pb-8">
      <header className="flex items-center gap-1.5 pb-1 pt-3.5">
        <Link to="/settings" aria-label="Back to settings" className="-ml-2 grid size-11 flex-none place-items-center text-ink">
          <BackIcon />
        </Link>
        <h1 className="m-0 font-display text-2xl font-bold tracking-tight">Niamind team</h1>
      </header>
      <TeamGate>
        <TeamTools />
      </TeamGate>
    </div>
  );
}

function TeamTools() {
  const startSpace = useCreate((s) => s.startSpace);
  const spaces = useQuery({ queryKey: ['admin', 'spaces'], queryFn: adminApi.spaces });
  const list = spaces.data ?? [];
  const open = list.filter((s) => s.status === 'open');
  const forming = list.filter((s) => s.status === 'forming');

  return (
    <div>
      <p className="m-0 text-[15px] leading-snug text-muted">Who runs Niamind, and every space on it. Only the team sees this page.</p>

      <TeamWatch />
      <TeamReports />
      <TeamMembers />
      <MyTwoStep />
      <TeamOwn />
      <TeamAccounts />
      <TeamTopics />
      <TeamLimits />

      <h2 className="nm-heading mb-2 mt-9">Spaces</h2>
      <p className="m-0 text-[15px] leading-snug text-muted">Spaces you start open straight away. Put someone in charge of a space and they can edit it too.</p>
      <Button className="mt-3" onClick={startSpace}>
        New space
      </Button>

      {spaces.isPending ? <p className="mt-6 text-muted">Loading spaces…</p> : null}
      {spaces.isError ? <p role="alert" className="mt-6 font-bold text-rust-deep">{describeError(spaces.error)}</p> : null}

      {open.length ? (
        <>
          <h3 className="nm-heading mb-3 mt-7">Open · {open.length}</h3>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">{open.map((s) => <TeamRow key={s.id} s={s} />)}</ul>
        </>
      ) : null}
      {forming.length ? (
        <>
          <h3 className="nm-heading mb-3 mt-7">Forming · {forming.length}</h3>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">{forming.map((s) => <TeamRow key={s.id} s={s} />)}</ul>
        </>
      ) : null}
      {spaces.isSuccess && !list.length ? <p className="mt-6 text-muted">No spaces yet. Start the first one.</p> : null}
    </div>
  );
}

/** Photo limits: how many a day, per post, per space and per album. They apply as soon as they are saved. */
function TeamLimits() {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const limits = useQuery({ queryKey: ['admin', 'limits'], queryFn: adminApi.limits });
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = limits.data ?? [];
  const valueOf = (l: AppLimit) => draft[l.key] ?? String(l.value);
  const changed = list.filter((l) => valueOf(l) !== String(l.value));
  const bad = list.find((l) => {
    const n = Number(valueOf(l));
    return !Number.isInteger(n) || n < l.min || n > l.max;
  });

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (bad) return setError(`${bad.label}: pick a number from ${bad.min} to ${bad.max}.`);
    setBusy(true);
    setError(null);
    try {
      const fresh = await adminApi.setLimits(Object.fromEntries(changed.map((l) => [l.key, Number(valueOf(l))])));
      qc.setQueryData(['admin', 'limits'], fresh);
      void qc.invalidateQueries({ queryKey: ['media', 'limits'] });
      setDraft({});
      say('Saved. It applies straight away.');
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="team-limits" className="mt-5 rounded-[20px] border-[1.5px] border-ink bg-paper p-3.5">
      <h2 id="team-limits" className="nm-heading">Photo limits</h2>
      <p className="m-0 mt-1 text-[14px] leading-snug text-muted">For everyone, as soon as you save. Lowering one never deletes photos people already have.</p>
      {limits.isPending ? <p className="m-0 mt-3 text-muted">Loading…</p> : null}
      {limits.isError ? <p role="alert" className="m-0 mt-3 font-bold text-rust-deep">{describeError(limits.error)}</p> : null}
      <form noValidate onSubmit={(e) => void save(e)}>
        <ul className="m-0 mt-2 flex list-none flex-col gap-3 p-0">
          {list.map((l) => (
            <li key={l.key}>
              <label className="flex items-center gap-3">
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-bold">{l.label}</span>
                  <span className="block text-[13px] text-muted">
                    {l.hint ? `${l.hint} ` : ''}From {l.min} to {l.max}{l.value !== l.default ? `. Usually ${l.default}.` : '.'}
                  </span>
                </span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={l.min}
                  max={l.max}
                  step={1}
                  value={valueOf(l)}
                  onChange={(e) => setDraft((d) => ({ ...d, [l.key]: e.target.value }))}
                  className="nm-field !min-h-11 !w-24 flex-none !py-2 text-right"
                />
              </label>
            </li>
          ))}
        </ul>
        {list.length ? (
          <div className="mt-3 flex gap-2">
            <Button type="submit" disabled={busy || !changed.length}>Save limits</Button>
            {changed.length ? <Button type="button" variant="secondary" onClick={() => { setDraft({}); setError(null); }}>Undo</Button> : null}
          </div>
        ) : null}
      </form>
      {error ? <p role="alert" className="m-0 mt-2 text-sm font-bold text-rust-deep">{error}</p> : null}
    </section>
  );
}

/** Who is on the team: add someone by handle, take someone off (yourself too, while someone else is on it). */
function TeamMembers() {
  const qc = useQueryClient();
  const say = useToast((x) => x.say);
  const navigate = useNavigate();
  const setUser = useAuth((s) => s.setUser);
  const members = useQuery({ queryKey: ['admin', 'team'], queryFn: adminApi.team });
  const [handle, setHandle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<TeamMember | null>(null);
  const [resetting, setResetting] = useState<TeamMember | null>(null);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const h = handle.trim().replace(/^@/, '');
    if (!h) return;
    setBusy(true);
    setError(null);
    try {
      await adminApi.addToTeam(h);
      setHandle('');
      say(`@${h} is on the team now.`);
      await qc.invalidateQueries({ queryKey: ['admin', 'team'] });
    } catch (err) {
      setError(spaceError(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (m: TeamMember) => {
    setBusy(true);
    setError(null);
    try {
      await adminApi.removeFromTeam(m.handle);
      setLeaving(null);
      if (m.you) {
        setUser(await authApi.me()); // the team page and its tools go with it
        say('You’re off the team.');
        void navigate({ to: '/' });
        return;
      }
      say(`${m.name} is off the team.`);
      await qc.invalidateQueries({ queryKey: ['admin', 'team'] });
    } catch (err) {
      setError(spaceError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="team-people" className="mt-7 rounded-[20px] border-[1.5px] border-ink bg-paper p-3.5">
      <h2 id="team-people" className="nm-heading">On the team</h2>
      <p className="m-0 mt-1 text-[14px] leading-snug text-muted">They can do everything on this page, including adding and removing people here.</p>
      <ul className="m-0 mt-3 flex list-none flex-col gap-2 p-0">
        {(members.data ?? []).map((m) => (
          <li key={m.handle} className="flex min-h-11 items-center gap-2">
            <span className="min-w-0 flex-1">
              <span className="font-bold">{m.name}</span> <span className="text-muted">{m.handle}</span>
              {m.you ? <span className="ml-1.5 rounded-full bg-mint px-2 py-0.5 text-[12px] font-bold">you</span> : null}
              <span className={['block text-[14px] font-semibold', m.two_step ? 'text-link' : 'text-rust-deep'].join(' ')}>{m.two_step ? 'Two-step sign-in is on' : 'Not set up yet'}</span>
            </span>
            {m.two_step && !m.you ? (
              <button type="button" disabled={busy} onClick={() => setResetting(m)} aria-label={`Reset two-step sign-in for ${m.name}`} className="min-h-11 bg-transparent px-1.5 text-[14px] font-bold text-ink underline">
                Reset
              </button>
            ) : null}
            {(members.data?.length ?? 0) > 1 ? (
              <button type="button" disabled={busy} onClick={() => setLeaving(m)} className="min-h-11 bg-transparent px-1.5 text-[14px] font-bold text-rust-deep underline">
                {m.you ? 'Leave the team' : 'Remove'}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {leaving ? (
        <div role="alertdialog" aria-label={leaving.you ? 'Leave the team?' : `Take ${leaving.name} off the team?`} className="mt-2 rounded-2xl border-[1.5px] border-rust-deep p-3">
          <p className="m-0 font-bold">{leaving.you ? 'Leave the team?' : `Take ${leaving.name} off the team?`}</p>
          <p className="m-0 mt-1 text-[14px] text-muted">{leaving.you ? 'You lose this page straight away. Someone on the team can add you back.' : 'They lose this page straight away. The spaces they look after stay theirs to edit.'}</p>
          <div className="mt-3 flex gap-2">
            <Button variant="secondary" onClick={() => setLeaving(null)}>Cancel</Button>
            <Button disabled={busy} className="!bg-rust-deep !text-paper" onClick={() => void remove(leaving)}>
              {leaving.you ? 'Leave' : 'Remove'}
            </Button>
          </div>
        </div>
      ) : null}
      <Sheet open={!!resetting} onClose={() => setResetting(null)} title={resetting ? `Reset ${resetting.name}’s two-step sign-in?` : 'Reset'}>
        {resetting ? (
          <>
            <p className="m-0 mb-4 text-muted">For a lost phone with no backup codes. They’re signed out everywhere and set it up again. Your own 6 digits first.</p>
            <CodeForm
              button="Reset"
              onCode={async (code) => {
                await twoStepApi.reset(resetting.handle, code);
                setResetting(null);
                say(`Reset. We emailed ${resetting.name}.`);
                await qc.invalidateQueries({ queryKey: ['admin', 'team'] });
              }}
            />
          </>
        ) : null}
      </Sheet>
      <form onSubmit={(e) => void add(e)} className="mt-3 flex gap-2">
        <input className="nm-field !min-h-11 min-w-0 flex-1 !py-2" aria-label="Handle of someone to add to the team" placeholder="@handle" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={21} value={handle} onChange={(e) => setHandle(e.target.value)} />
        <Button type="submit" variant="secondary" disabled={busy || !handle.trim()}>
          Add
        </Button>
      </form>
      {error ? <p role="alert" className="m-0 mt-2 text-sm font-bold text-rust-deep">{error}</p> : null}
    </section>
  );
}

function TeamRow({ s }: { s: AdminSpace }) {
  const qc = useQueryClient();
  const say = useToast((x) => x.say);
  const editSpace = useCreate((x) => x.editSpace);
  const [handle, setHandle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin'] });

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await refresh();
      void qc.invalidateQueries({ queryKey: ['spaces'] });
      say(done);
      return true;
    } catch (e) {
      setError(spaceError(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const h = handle.trim().replace(/^@/, '');
    if (!h) return;
    if (await run(() => adminApi.addKeeper(s.id, h), `@${h} now looks after ${s.title}.`)) setHandle('');
  };

  return (
    <li className="rounded-[20px] border-[1.5px] border-ink bg-paper p-3.5">
      <div className="flex items-start gap-3">
        <SpaceBadge space={s} size={44} />
        <div className="min-w-0 flex-1">
          <p className="m-0 text-[17px] font-bold leading-tight">{s.title}</p>
          <p className="m-0 mt-0.5 text-[13px] font-bold text-muted">
            {s.memberCount} {s.memberCount === 1 ? 'person' : 'people'} · {s.postCount} {s.postCount === 1 ? 'post' : 'posts'}
            {s.fromPage ? ` · ${s.fromPage} from its page` : ''}
            {s.photos?.length ? ` · ${s.photos.length} ${s.photos.length === 1 ? 'photo' : 'photos'}` : ''}
          </p>
          <p className="m-0 mt-1 line-clamp-2 text-[14px] leading-snug text-muted">{s.about}</p>
        </div>
      </div>

      <div className="mt-3">
        <p className="m-0 text-[13px] font-bold">In charge</p>
        {s.keepers?.length ? (
          <ul className="m-0 mt-1.5 flex list-none flex-wrap gap-1.5 p-0">
            {s.keepers.map((k) => (
              <li key={k.handle} className="flex items-center gap-1 rounded-full border-[1.5px] border-ink bg-mint py-0.5 pl-3 pr-1 text-[14px] font-bold">
                {k.name} <span className="font-semibold text-muted">{k.handle}</span>
                <button
                  type="button"
                  disabled={busy}
                  aria-label={`Take ${k.name} off ${s.title}`}
                  onClick={() => void run(() => adminApi.removeKeeper(s.id, k.handle), `${k.name} no longer looks after ${s.title}.`)}
                  className="grid size-8 place-items-center rounded-full text-[17px] leading-none"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 mt-0.5 text-[14px] text-muted">Nobody yet.</p>
        )}
        <form onSubmit={(e) => void add(e)} className="mt-2 flex gap-2">
          <input className="nm-field !min-h-11 min-w-0 flex-1 !py-2" aria-label={`Handle of someone to put in charge of ${s.title}`} placeholder="@handle" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={21} value={handle} onChange={(e) => setHandle(e.target.value)} />
          <Button type="submit" variant="secondary" disabled={busy || !handle.trim()}>
            Add
          </Button>
        </form>
      </div>

      {error ? <p role="alert" className="m-0 mt-2 text-sm font-bold text-rust-deep">{error}</p> : null}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={() => editSpace(s)}>
          Edit
        </Button>
        {confirming ? null : (
          <button type="button" onClick={() => setConfirming(true)} className="min-h-11 bg-transparent px-1.5 text-[15px] font-bold text-rust-deep underline">
            Delete
          </button>
        )}
      </div>
      {confirming ? (
        <div role="alertdialog" aria-label={`Delete ${s.title}?`} className="mt-3 rounded-2xl border-[1.5px] border-rust-deep p-3">
          <p className="m-0 mb-3 font-bold">Delete {s.title} for good?</p>
          <TypeToConfirm name={s.title} busy={busy} onCancel={() => setConfirming(false)} onConfirm={() => void run(() => adminApi.deleteSpace(s.id), `${s.title} is deleted.`)} />
        </div>
      ) : null}
    </li>
  );
}
