import { SpaceCover } from '@/features/spaces/SpaceCover';
import { KnownHere } from './KnownHere';
import { ShowMe } from './ShowMe';
import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorCode, qk } from '@/data/api';
import { Button, useToast } from '@/ui';

import { RemovedBox } from './RemovedBox';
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
  const [shown, setShown] = useState(false);
  const { data: space, isPending, isError } = useQuery({ queryKey: qk.space(slug), queryFn: () => api.space(slug) });
  useEffect(() => forgetJoin(), []);

  if (isPending)
    return (
      <p className="nm-muted mt-6" role="status">
        Opening the space…
      </p>
    );
  if (isError || !space) return <p className="nm-muted mt-6">That space isn’t here any more.</p>;
  // yours, and not open yet: what's happening with it is on the list of your spaces
  if (space.status !== 'open') return <Navigate to="/spaces" replace />;
  if (space.joined) return <Navigate to="/out-there" search={{ space: space.id }} replace />;

  const join = async () => {
    setBusy(true);
    try {
      // the house rules are on this screen, above the button, so joining agrees to them
      await api.joinSpace(space.id, { agreeRules: !!space.rules?.length, via, shown });
      await qc.invalidateQueries({ queryKey: ['spaces'] });
      void navigate({ to: '/out-there', search: { space: space.id } });
    } catch (e) {
      // removed while this was open: show that, with the way to ask, in place of Join
      if (errorCode(e) === 'removed') await qc.invalidateQueries({ queryKey: qk.space(slug) });
      else say(spaceError(e));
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
        <h1 id="space-title" className="m-0 font-display text-[34px] font-bold leading-none tracking-tight">
          {space.title}
        </h1>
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
          <RemovedBox slug={space.id} title={space.title} state={space.removed} />
        ) : (
          <>
            <ShowMe on={shown} onChange={setShown} />
            <Button className="mt-4" onClick={() => void join()} disabled={busy}>
              {space.rules?.length ? 'Agree and join' : 'Join'}
            </Button>
          </>
        )}
      </div>
    </section>
  );
}
