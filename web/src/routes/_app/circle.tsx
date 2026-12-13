import { createFileRoute } from '@tanstack/react-router';
import { CircleScreen } from '@/features/circle/CircleScreen';

export const Route = createFileRoute('/_app/circle')({ component: CircleScreen });
