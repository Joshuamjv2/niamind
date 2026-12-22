import { createFileRoute, redirect } from '@tanstack/react-router';
import { useAuth } from '@/features/auth/store';
import { rememberJoin } from '@/features/spaces/pendingJoin';

/**
 * The Join button on a space's public page (niamind.com/spaces/<name>) comes here.
 * Signed in: straight to the space. Not yet: sign up first, and the space is waiting afterwards.
 */
export const Route = createFileRoute('/join/$slug')({
  beforeLoad: async ({ params }) => {
    await useAuth.getState().bootstrap();
    const { status } = useAuth.getState();
    if (status === 'signedIn')
      throw redirect({ to: '/space/$slug', params: { slug: params.slug }, search: { via: 'page' } });
    if (status === 'unreachable') throw redirect({ to: '/auth/offline' });
    rememberJoin(params.slug);
    throw redirect({ to: '/auth/signup' });
  },
});
