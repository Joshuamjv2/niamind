import { createFileRoute } from '@tanstack/react-router';
import { LetterReader } from '@/features/letters/LetterReader';

export const Route = createFileRoute('/letters/$id')({ component: LetterReader });
