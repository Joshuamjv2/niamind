import { type ReactNode, useEffect } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { api, clock, qk } from '@/data/api';
import { SpaceToJoin } from '@/features/spaces/SpaceToJoin';
import { DidNotLoad, Waiting } from '@/ui';
import { useRefreshRooms } from './hooks';
import { forgetRoom } from './pendingRoom';
import { useRoomUi } from './roomStore';

/**
 * You came with a link or an invite to a room in a space you aren't in: that space first (what it is, its house
 * rules), then the room. If the room has gone, the space on its own, or `closed`.
 */
export function RoomFromOutside({
  id,
  ask,
  inSpace,
  closed,
}: {
  id: string;
  ask: boolean;
  inSpace?: string | undefined;
  closed: ReactNode;
}) {
  const navigate = useNavigate();
  const refresh = useRefreshRooms();
  const askJoin = useRoomUi((s) => s.askJoin);
  const room = useQuery({ queryKey: ['rooms', 'outside', id], queryFn: () => api.roomOutside(id), enabled: ask });
  const slug = room.data?.spaceId ?? (ask && !room.data ? inSpace : undefined);
  const space = useQuery({
    queryKey: qk.space(slug ?? ''),
    queryFn: () => api.space(slug!),
    enabled: !!slug,
    retry: 1,
  });
  useEffect(() => forgetRoom(), []);

  if (!ask) return closed;
  if (room.isError) return <DidNotLoad error={room.error} again={room.refetch} className="mt-6" />;
  if (room.isPending || (slug && space.isPending)) return <Waiting as="page" className="mt-4" />;
  if (!space.data || space.data.status !== 'open' || (!room.data && space.data.joined)) return closed;

  const goIn = async () => {
    if (!room.data) return void navigate({ to: '/out-there', search: { space: slug } });
    try {
      await api.joinRoom(id);
      await refresh(id);
    } catch {
      // it hasn't started, or it's full: its card says which, and what you can do
      await refresh(id);
      askJoin(id);
      void navigate({ to: '/out-there', search: { space: slug } });
    }
  };
  const name = room.data?.title || 'The room';
  return (
    <SpaceToJoin
      space={space.data}
      go={room.data ? 'go to the room' : undefined}
      joined={() => void goIn()}
      before={
        room.data ? (
          <p className="m-0 mt-4 rounded-2xl border-[1.5px] border-ink bg-butter px-4 py-3 leading-snug">
            <span className="block text-[13px] text-muted">
              {space.data.private ? 'The room is in here' : 'Then you go to'}
            </span>
            <b>{name}</b>
            {room.data.starts ? <span> · {clock(room.data.starts)}</span> : null}
          </p>
        ) : (
          <p className="m-0 mt-4 font-bold">That room has ended.</p>
        )
      }
    />
  );
}
