import { useState, type FormEvent } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { adminApi, type TeamMember } from '@/data/api/admin';
import { authApi } from '@/data/api/auth';
import { twoStepApi } from '@/data/api/twoStep';
import { useAuth } from '@/features/auth/store';
import { spaceError } from '@/features/spaces/messages';
import { CodeForm } from '@/features/twoStep/CodeForm';
import { Button, Sheet, useToast } from '@/ui';

/** Who is on the team: add someone by handle, take someone off (yourself too, while someone else is on it). */
export function TeamMembers() {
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
    <section aria-labelledby="team-people" className="mt-3 rounded-[20px] border-[1.5px] border-ink bg-paper p-3.5">
      <h2 id="team-people" className="nm-heading">
        On the team
      </h2>
      <ul className="m-0 mt-3 flex list-none flex-col gap-2 p-0">
        {(members.data ?? []).map((m) => (
          <li key={m.handle} className="flex min-h-11 items-center gap-2">
            <span className="min-w-0 flex-1">
              <span className="font-bold">{m.name}</span> <span className="text-muted">{m.handle}</span>
              {m.you ? (
                <span className="ml-1.5 rounded-full bg-mint px-2 py-0.5 text-[12px] font-bold">you</span>
              ) : null}
              <span
                className={['block text-[14px] font-semibold', m.two_step ? 'text-link' : 'text-rust-deep'].join(' ')}
              >
                {m.two_step ? 'Two-step sign-in is on' : 'Not set up yet'}
              </span>
            </span>
            {m.two_step && !m.you ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => setResetting(m)}
                aria-label={`Reset two-step sign-in for ${m.name}`}
                className="min-h-11 bg-transparent px-1.5 text-[14px] font-bold text-ink underline"
              >
                Reset
              </button>
            ) : null}
            {(members.data?.length ?? 0) > 1 ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => setLeaving(m)}
                className="min-h-11 bg-transparent px-1.5 text-[14px] font-bold text-rust-deep underline"
              >
                {m.you ? 'Leave the team' : 'Remove'}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {leaving ? (
        <div
          role="alertdialog"
          aria-label={leaving.you ? 'Leave the team?' : `Take ${leaving.name} off the team?`}
          className="mt-2 rounded-2xl border-[1.5px] border-rust-deep p-3"
        >
          <p className="m-0 font-bold">{leaving.you ? 'Leave the team?' : `Take ${leaving.name} off the team?`}</p>
          <p className="m-0 mt-1 text-[14px] text-muted">
            {leaving.you
              ? 'You lose this page straight away. Someone on the team can add you back.'
              : 'They lose this page straight away. The spaces they look after stay theirs to edit.'}
          </p>
          <div className="mt-3 flex gap-2">
            <Button variant="secondary" onClick={() => setLeaving(null)}>
              Cancel
            </Button>
            <Button disabled={busy} className="!bg-rust-deep !text-paper" onClick={() => void remove(leaving)}>
              {leaving.you ? 'Leave' : 'Remove'}
            </Button>
          </div>
        </div>
      ) : null}
      <Sheet
        open={!!resetting}
        onClose={() => setResetting(null)}
        title={resetting ? `Reset ${resetting.name}’s two-step sign-in?` : 'Reset'}
      >
        {resetting ? (
          <>
            <p className="m-0 mb-4 text-muted">
              For a lost phone with no backup codes. They’re signed out everywhere and set it up again. Your own 6
              digits first.
            </p>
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
        <input
          className="nm-field !min-h-11 min-w-0 flex-1 !py-2"
          aria-label="Handle of someone to add to the team"
          placeholder="@handle"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          maxLength={21}
          value={handle}
          onChange={(e) => setHandle(e.target.value)}
        />
        <Button type="submit" variant="secondary" disabled={busy || !handle.trim()}>
          Add
        </Button>
      </form>
      {error ? (
        <p role="alert" className="m-0 mt-2 text-sm font-bold text-rust-deep">
          {error}
        </p>
      ) : null}
    </section>
  );
}
