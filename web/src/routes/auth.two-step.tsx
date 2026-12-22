import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { TwoStepScreen } from '@/features/auth/screens/TwoStepScreen';
import { redirectIfSignedIn } from '@/features/auth/guards';

export const Route = createFileRoute('/auth/two-step')({
  validateSearch: z.object({ next: z.string().optional() }),
  beforeLoad: () => redirectIfSignedIn(),
  component: () => <TwoStepScreen next={Route.useSearch().next} />,
});
