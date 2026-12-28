import { createFileRoute, redirect } from '@tanstack/react-router';
import { z } from 'zod';
import { useAuth } from '@/features/auth/store';
import { rememberRoomToJoin } from '@/features/rooms/pendingRoom';

/**
 * The Join button on a room's page (niamind.com/rooms/<id>) comes here.
 * Signed in: to the room, by way of its space. Not yet: sign up first, and the room is waiting afterwards.
 */
export const Route = createFileRoute('/come/$id')({
  validateSearch: z.object({
    code: z.coerce.string().optional().catch(undefined),
    in: z.string().optional().catch(undefined),
  }),
  beforeLoad: async ({ params, search }) => {
    await useAuth.getState().bootstrap();
    const { status } = useAuth.getState();
    if (status === 'signedIn') throw redirect({ to: '/rooms/$id', params, search, replace: true });
    if (status === 'unreachable') throw redirect({ to: '/auth/offline' });
    rememberRoomToJoin({
      id: params.id,
      ...(search.code ? { code: search.code } : {}),
      ...(search.in ? { in: search.in } : {}),
    });
    throw redirect({ to: '/auth/signup' });
  },
});
