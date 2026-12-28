import { createFileRoute, redirect } from '@tanstack/react-router';
import { AppShell } from '@/app/shell/AppShell';
import { requireSignedIn } from '@/features/auth/guards';
import { pendingLetter } from '@/features/letters/pendingLetter';

/** Everything inside the app needs a signed-in person; otherwise: sign-in screen, and back here afterwards. */
export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ location }) => {
    await requireSignedIn(location);
    // they joined to write back to a letter: that first
    const code = pendingLetter();
    if (code) throw redirect({ to: '/letter/$code', params: { code }, replace: true });
  },
  component: AppShell,
});
