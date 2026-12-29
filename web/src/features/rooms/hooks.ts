import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorCode, qk, type Room } from '@/data/api';
import { useNow } from './roomTime';
import { every, useLive } from '@/data/live';

const over = (r: Room, now: number) => !r.startsAt && (!!r.closing || (!!r.endsAt && r.endsAt <= now));

/**
 * Rooms are live. With the live connection on, the server says when something changed and these barely
 * ask; without it (a network that blocks it), they ask every few seconds, as before.
 */
export const useRooms = () => {
  const on = useLive((s) => s.on);
  const { data: current } = useCurrentRoom();
  const now = useNow();
  const q = useQuery({ queryKey: qk.rooms, queryFn: api.rooms, refetchInterval: every(on, 10_000) });
  // one whose time ran out since we last asked isn't a room to join any more
  const data = q.data?.filter((r) => r.id === current || !over(r, now));
  return { ...q, data };
};
export const useCurrentRoom = () => {
  const on = useLive((s) => s.on);
  return useQuery({ queryKey: qk.currentRoom, queryFn: api.currentRoom, refetchInterval: every(on, 5_000) });
};
export const useRoomView = (id: string | null | undefined, live = true) => {
  const on = useLive((s) => s.on);
  return useQuery({
    queryKey: qk.room(id ?? ''),
    queryFn: () => api.roomView(id!),
    enabled: !!id,
    refetchInterval: (q) =>
      !live || errorCode(q.state.error) === 'removed'
        ? false
        : q.state.data?.door === 'waiting' && !q.state.data.joined
          ? 4_000 // at the door: this is also how they know you're still there
          : every(on, 2_500, 30_000),
  });
};

export function useRefreshRooms() {
  const qc = useQueryClient();
  return (id?: string) =>
    Promise.all([
      qc.invalidateQueries({ queryKey: qk.rooms }),
      qc.invalidateQueries({ queryKey: qk.currentRoom }),
      id ? qc.invalidateQueries({ queryKey: qk.room(id) }) : Promise.resolve(),
    ]);
}
