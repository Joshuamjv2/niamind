import { createFileRoute } from '@tanstack/react-router';
import { SentScreen } from '@/features/feed/SentScreen';

export const Route = createFileRoute('/_app/sent/$id')({ component: SentScreen });
