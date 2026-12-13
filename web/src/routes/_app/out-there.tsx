import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { FeedScreen } from '@/features/feed/FeedScreen';

export const Route = createFileRoute('/_app/out-there')({
  validateSearch: z.object({ space: z.string().optional() }),
  component: FeedScreen,
});
