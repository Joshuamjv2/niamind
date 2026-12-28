import { SpaceCover } from '@/features/spaces/SpaceCover';
import { KnownHere } from './KnownHere';
import { WayIn } from './WayIn';
import { useEffect } from 'react';
import { Navigate, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { isApiError } from '@/data/http/errors';
import { Button, DidNotLoad, Lock, Waiting } from '@/ui';

import { SpaceBadge } from './SpaceBadge';
import { SpacePhotos } from './SpacePhotos';
import { HouseRules } from './HouseRules';
import { forgetJoin } from './pendingJoin';

/** A space you're not in yet, the way its public page shows it, with the way in. Already in: straight to it. */
export function JoinSpaceScreen() {
  const { slug } = useParams({ from: '/_app/space/$slug' });
  const { via } = useSearch({ from: '/_app/space/$slug' });
  const navigate = useNavigate();
  const {
    data: space,
    isPending,
    error,
    refetch,
  } = useQuery({ queryKey: qk.space(slug), queryFn: () => api.space(slug) });
  useEffect(() => forgetJoin(), []);

  if (isPending) return <Waiting as="page" className="mt-4" />;
  if (!space)
    return error && !(isApiError(error) && error.status === 404) ? (
      <DidNotLoad error={error} again={refetch} className="mt-6" />
    ) : (
      <div className="mt-6">
        <p className="mb-4 mt-0 font-bold">That space isn’t here any more.</p>
        <Button onClick={() => void navigate({ to: '/spaces' })}>Find a space</Button>
      </div>
    );
  // yours, and not open yet: what's happening with it is on the list of your spaces
  if (space.status !== 'open') return <Navigate to="/spaces" replace />;
  if (space.joined) return <Navigate to="/out-there" search={{ space: space.id }} replace />;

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
        {space.private ? <Lock size={22} /> : null}
      </div>
      <p className="m-0 mt-2.5 whitespace-pre-line text-base leading-snug text-muted">{space.about}</p>
      <KnownHere space={space} full />
      <SpacePhotos photos={space.photos ?? []} title={space.title} className="mt-3" />
      {space.rules?.length ? (
        <div className="mt-4">
          <HouseRules rules={space.rules} title="House rules" />
        </div>
      ) : null}
      {space.gathering ? <p className="mb-0 mt-5 font-bold">Opens when a few more join</p> : null}
      <div className="mt-5">
        <WayIn
          space={space}
          via={via}
          joined={() => void navigate({ to: '/out-there', search: { space: space.id } })}
        />
      </div>
    </section>
  );
}
