import { useEffect } from 'react';
import { Navigate, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { isApiError } from '@/data/http/errors';
import { Button, DidNotLoad, Waiting } from '@/ui';

import { forgetJoin } from './pendingJoin';
import { SpaceToJoin } from './SpaceToJoin';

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
    <SpaceToJoin
      space={space}
      via={via}
      joined={() => void navigate({ to: '/out-there', search: { space: space.id } })}
    />
  );
}
