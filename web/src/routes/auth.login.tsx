import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { LoginScreen } from '@/features/auth/screens/LoginScreen';
import { redirectIfSignedIn } from '@/features/auth/guards';

export const Route = createFileRoute('/auth/login')({
  validateSearch: z.object({ next: z.string().optional() }),
  beforeLoad: () => redirectIfSignedIn(),
  component: () => <LoginScreen next={Route.useSearch().next} />,
});
