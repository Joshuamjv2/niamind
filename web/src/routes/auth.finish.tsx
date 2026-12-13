import { createFileRoute } from '@tanstack/react-router';
import { FinishScreen } from '@/features/auth/screens/FinishScreen';

export const Route = createFileRoute('/auth/finish')({ component: FinishScreen });
