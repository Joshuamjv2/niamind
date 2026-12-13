import { redirect } from '@tanstack/react-router';
import { useAuth } from './store';

/** For routes that need a signed-in person. Waits until we know who is signed in. */
export async function requireSignedIn(location: { href: string }) {
  await useAuth.getState().bootstrap();
  const { status } = useAuth.getState();
  if (status === 'signedIn') return;
  if (status === 'unreachable') throw redirect({ to: '/auth/offline' });
  throw redirect({ to: '/auth/login', search: { next: location.href } });
}

/** For the sign-in and sign-up screens: someone already signed in has no business there. */
export async function redirectIfSignedIn() {
  await useAuth.getState().bootstrap();
  if (useAuth.getState().status === 'signedIn') throw redirect({ to: '/' });
}
