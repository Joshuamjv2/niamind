import { createFileRoute } from '@tanstack/react-router';
import { AppShell } from '@/app/shell/AppShell';
import { requireSignedIn } from '@/features/auth/guards';

/** Everything inside the app needs a signed-in person; otherwise: sign-in screen, and back here afterwards. */
export const Route = createFileRoute('/_app')({
  beforeLoad: ({ location }) => requireSignedIn(location),
  component: AppShell,
});
