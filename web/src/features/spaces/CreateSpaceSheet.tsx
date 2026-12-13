import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk, SPACE_MIN_MEMBERS } from '@/data/api';
import { Avatar, Button, Sheet, useToast, Hint } from '@/ui';
import { useCreate } from '@/features/create/createStore';
import { spaceError } from './messages';

const COLOURS = ['#FFF1C7', '#CBEAE4', '#FBD8C4', '#E4DDF5', '#D8ECF7', '#F3E6CF'];

/** Start a space: a name, a line about who it is for, a colour. It forms until enough people are in. */
export function CreateSpaceSheet() {
  const { createSpaceOpen, closeCreateSpace } = useCreate();
  return (
    <Sheet open={createSpaceOpen} onClose={closeCreateSpace} title="Start a space" size="tall">
      <CreateForm />
    </Sheet>
  );
}

function CreateForm() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const say = useToast((s) => s.say);
  const invite = useCreate((s) => s.invite);
  const [title, setTitle] = useState('');
  const [about, setAbout] = useState('');
  const [colour, setColour] = useState(COLOURS[0]!);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const label = 'mb-1.5 mt-4 block text-[13px] font-bold text-muted';

  return (
    <form
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        setBusy(true);
        try {
          const id = await api.createSpace({ title, about, colour });
          await qc.invalidateQueries({ queryKey: ['spaces'] });
          say(`${title.trim()} is forming. It opens at ${SPACE_MIN_MEMBERS} people.`);
          void navigate({ to: '/spaces' });
          invite(id);
        } catch (err) {
          setError(spaceError(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <Hint id="create-space" className="text-[15px] leading-snug text-muted">A space opens once {SPACE_MIN_MEMBERS} people are in, so nobody walks into an empty room. Until then it’s forming, and people can join its waiting list.</Hint>
      <label className={label} htmlFor="space-name">Name</label>
      <input id="space-name" className="nm-field" placeholder="Slow mornings" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={40} aria-invalid={!!error} aria-describedby={error ? 'space-error' : undefined} />
      <label className={label} htmlFor="space-about">Who is it for?</label>
      <textarea id="space-about" className="nm-field resize-none" rows={3} placeholder="Coffee, quiet, and starting the day gently." value={about} onChange={(e) => setAbout(e.target.value)} maxLength={140} />
      <p className="m-0 mt-1 text-right text-xs text-muted">{about.length}/140</p>
      <fieldset className="m-0 border-0 p-0">
        <legend className={label + ' p-0'}>Colour</legend>
        <div className="flex flex-wrap gap-2.5">
          {COLOURS.map((c) => (
            <button key={c} type="button" aria-label={`Colour ${c}`} aria-pressed={colour === c} onClick={() => setColour(c)} className="size-11 rounded-xl" style={{ background: c, border: colour === c ? '3px solid var(--color-ink)' : '2px solid color-mix(in srgb, var(--color-ink) 30%, transparent)' }} />
          ))}
        </div>
      </fieldset>
      {error ? <p id="space-error" role="alert" className="m-0 mt-3 font-bold text-rust-deep">{error}</p> : null}
      <Button type="submit" className="mt-5 w-full" disabled={busy || title.trim().length < 3}>Start it</Button>
    </form>
  );
}

/** Invite people from your circle to a forming space. */
export function InviteSheet() {
  const { inviteFor, closeInvite } = useCreate();
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const { data: circle } = useQuery({ queryKey: qk.circle, queryFn: api.circle, enabled: !!inviteFor });
  const [picked, setPicked] = useState<string[]>([]);
  const friends = circle?.friends ?? [];
  const close = () => {
    setPicked([]);
    closeInvite();
  };
  return (
    <Sheet open={!!inviteFor} onClose={close} title="Invite friends">
      <p className="m-0 text-[15px] leading-snug text-muted">Only people in your circle. They get one quiet invite, and can say no without you being told.</p>
      {friends.length === 0 ? <p className="mt-4 text-muted">Your circle is empty for now. Spaces also fill from their waiting lists.</p> : null}
      <div className="mt-3 flex flex-col">
        {friends.map((f) => {
          const on = picked.includes(f.id);
          return (
            <label key={f.id} className="nm-line flex min-h-14 items-center gap-3 py-1.5">
              <Avatar a={f.avatar} size={40} />
              <span className="flex-1 text-[17px] font-bold">{f.name}</span>
              <input type="checkbox" className="size-6 accent-teal" checked={on} onChange={() => setPicked((p) => (on ? p.filter((x) => x !== f.id) : [...p, f.id]))} />
            </label>
          );
        })}
      </div>
      <div className="mt-4 flex gap-2.5">
        <Button
          className="flex-1"
          disabled={picked.length === 0}
          onClick={async () => {
            try {
              const n = await api.inviteToSpace(inviteFor!, picked);
              await qc.invalidateQueries({ queryKey: ['spaces'] });
              say(n === 1 ? 'Invite sent.' : `${n} invites sent.`);
              close();
            } catch (e) {
              say(spaceError(e));
            }
          }}
        >
          Send {picked.length ? picked.length : ''} {picked.length === 1 ? 'invite' : 'invites'}
        </Button>
        <Button variant="secondary" onClick={close}>Later</Button>
      </div>
    </Sheet>
  );
}
