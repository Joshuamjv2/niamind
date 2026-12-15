import { createFileRoute, redirect } from '@tanstack/react-router';
import { z } from 'zod';
import { JournalScreen } from '@/features/journal/JournalScreen';

export const Route = createFileRoute('/_app/journal')({
  validateSearch: z.object({ tab: z.enum(['notebook', 'notes', 'todo', 'album', 'line']).optional() }),
  // the album moved to your profile, where your friends can see it
  beforeLoad: ({ search }) => {
    if (search.tab === 'album') throw redirect({ to: '/album', replace: true });
  },
  component: JournalScreen,
});
