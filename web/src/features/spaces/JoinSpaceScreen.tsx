import { SpaceCover } from '@/features/spaces/SpaceCover';
import { KnownHere } from './KnownHere';
import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { Button, Sheet, useToast } from '@/ui';

import { SpaceBadge } from './SpaceBadge';
import { SpacePhotos } from './SpacePhotos';
import { HouseRules } from './HouseRules';
import { spaceError } from './messages';
import { forgetJoin } from './pendingJoin';

/** A space you're not in yet, the way its public page shows it, with the way in. Already in: straight to it. */
export function JoinSpaceScreen() {
  const { slug } = useParams({ from: '/_app/space/$slug' });
  const { via } = useSearch({ from: '/_app/space/$slug' });
  const navigate = useNavigate();
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const [busy, setBusy] = useState(false);
  const { data: space, isPending, isError } = useQuery({ queryKey: qk.space(slug), queryFn: () => api.space(slug) });
  useEffect(() => forgetJoin(), []);

  if (isPending) return <p className="nm-muted mt-6" role="status">Opening the space…</p>;
  if (isError || !space) return <p className="nm-muted mt-6">That space isn’t here any more.</p>;
  if (space.joined && space.status === 'open') return <Navigate to="/out-there" search={{ space: space.id }} replace />;

  const forming = space.status === 'forming';
  const join = async () => {
    setBusy(true);
    try {
      // the house rules are on this screen, above the button, so joining agrees to them
      const status = await api.joinSpace(space.id, !!space.rules?.length, via);
      await qc.invalidateQueries({ queryKey: ['spaces'] });
      if (status === 'open') void navigate({ to: '/out-there', search: { space: space.id } });
      else {
        say(`You’re on the waiting list for ${space.title}.`);
        void navigate({ to: '/spaces' });
      }
    } catch (e) {
      say(spaceError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="space-title" className="nm-pop mt-2 pb-8">
      {space.cover ? (
        <div className="mb-4 overflow-hidden rounded-[20px] border-[1.5px] border-ink">
          <SpaceCover cover={space.cover} title={space.title} />
        </div>
      ) : null}
      <div className="flex items-center gap-3">
        {space.cover ? null : <SpaceBadge space={space} size={48} />}
        <h1 id="space-title" className="m-0 font-display text-[34px] font-bold leading-none tracking-tight">{space.title}</h1>
      </div>
      <p className="m-0 mt-2.5 whitespace-pre-line text-base leading-snug text-muted">{space.about}</p>
      <KnownHere space={space} full />
      <SpacePhotos photos={space.photos ?? []} title={space.title} className="mt-3" />
      {space.rules?.length ? (
        <div className="mt-4">
          <HouseRules rules={space.rules} title="House rules" />
        </div>
      ) : null}
      <div className="mt-5">
        {space.removed ? (
          <Removed slug={space.id} state={space.removed} />
        ) : space.joined ? (
          <p className="m-0 font-bold">You’re on the waiting list.</p>
        ) : (
          <Button onClick={() => void join()} disabled={busy}>
            {forming ? 'Join the waiting list' : space.rules?.length ? 'Agree and join' : 'Join'}
          </Button>
        )}
      </div>
    </section>
  );
}

/** Taken out of this space by the people who look after it: never by whom. They can ask the team to look, once. */
function Removed({ slug, state }: { slug: string; state: 'removed' | 'asked' | 'kept' }) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      await api.appealRemoval(slug, note);
      setAsking(false);
      await qc.invalidateQueries({ queryKey: qk.space(slug) });
      say('Sent. The Niamind team will look at it.');
    } catch (e) {
      say(spaceError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-2xl border-[1.5px] border-ink bg-paper p-3.5">
      <p className="m-0 font-bold">You were removed from this space.</p>
      {state === 'asked' ? <p className="m-0 mt-1 text-[15px] text-muted">The Niamind team is looking at it.</p> : null}
      {state === 'kept' ? <p className="m-0 mt-1 text-[15px] text-muted">The Niamind team looked at it and kept it that way.</p> : null}
      {state === 'removed' ? (
        <Button variant="secondary" className="mt-3" onClick={() => setAsking(true)}>Ask the team to look at this</Button>
      ) : null}
      <Sheet open={asking} onClose={() => setAsking(false)} title="Ask the team to look at this">
        <textarea
          className="nm-field"
          rows={3}
          maxLength={500}
          aria-label="Add a few words (optional)"
          placeholder="Add a few words (optional)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <Button className="mt-3 w-full" disabled={busy} onClick={() => void send()}>{busy ? 'Sending…' : 'Send'}</Button>
      </Sheet>
    </div>
  );
}
