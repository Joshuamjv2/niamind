import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { every, useLive } from '@/data/live';

/**
 * Rooms are live. With the live connection on, the server says when something changed and these barely
 * ask; without it (a network that blocks it), they ask every few seconds, as before.
 */
export const useRooms = () => {
  const on = useLive((s) => s.on);
  return useQuery({ queryKey: qk.rooms, queryFn: api.rooms, refetchInterval: every(on, 10_000) });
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
    refetchInterval: live ? every(on, 2_500, 30_000) : false,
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

export function roomSub(
  r: { here: number; cap: number; startsAt?: string; going?: boolean; closing?: boolean },
  youAreIn: boolean,
): string {
  if (youAreIn) return 'You’re here';
  if (r.closing) return 'Closing';
  if (r.startsAt) return r.going ? 'You’re going' : 'Coming up';
  if (r.here >= r.cap) return 'Full';
  return `${r.here} here`;
}
