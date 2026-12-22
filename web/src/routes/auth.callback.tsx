import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { CallbackScreen } from '@/features/auth/screens/CallbackScreen';

export const Route = createFileRoute('/auth/callback')({
  validateSearch: z.object({
    status: z.string().optional(),
    code: z.string().optional(),
    return_to: z.string().optional(),
  }),
  component: () => <CallbackScreen {...Route.useSearch()} />,
});
