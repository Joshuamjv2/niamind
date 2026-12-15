import { createFileRoute, redirect } from '@tanstack/react-router';
import { api, qk } from '@/data/api';
import { useAuth } from '@/features/auth/store';
import { isWelcomed, markWelcomed } from '@/features/onboarding/welcomed';
import { HomeScreen } from '@/features/home/HomeScreen';

/**
 * Home. Someone new (in no space yet) is sent to the welcome before Home draws anything, so they never
 * see Home flash first. Someone already in a space is marked as welcomed, so later visits skip the check.
 */
export const Route = createFileRoute('/_app/')({
  beforeLoad: async ({ context }) => {
    const id = useAuth.getState().user?.id;
    if (isWelcomed(id)) return;
    const spaces = await context.queryClient
      .ensureQueryData({ queryKey: qk.spaces, queryFn: api.spaces })
      .catch(() => null); // offline or a hiccup: show Home rather than block it
    if (spaces === null) return;
    if (spaces.length === 0) throw redirect({ to: '/welcome', replace: true });
    markWelcomed(id);
  },
  component: HomeScreen,
});
