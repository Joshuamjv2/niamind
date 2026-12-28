import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { LetterWriter } from '@/features/letters/LetterWriter';

export const Route = createFileRoute('/letters/new')({
  validateSearch: z.object({ to: z.string().optional(), space: z.string().optional() }),
  component: LetterWriter,
});
