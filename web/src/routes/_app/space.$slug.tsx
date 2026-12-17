import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { JoinSpaceScreen } from '@/features/spaces/JoinSpaceScreen';

/** One space, before you're in it: what it is, its house rules, and a way in. */
export const Route = createFileRoute('/_app/space/$slug')({
  validateSearch: z.object({ via: z.literal('page').optional() }),
  component: JoinSpaceScreen,
});
