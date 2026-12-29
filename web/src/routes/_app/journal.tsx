import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { JournalScreen } from '@/features/journal/JournalScreen';

export const Route = createFileRoute('/_app/journal')({
  validateSearch: z.object({
    tab: z.enum(['notebook', 'notes', 'todo', 'album', 'kept', 'line']).optional().catch(undefined),
  }),
  component: JournalScreen,
});
