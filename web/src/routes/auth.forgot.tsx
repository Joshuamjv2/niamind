import { createFileRoute } from '@tanstack/react-router';
import { ForgotScreen } from '@/features/auth/screens/ForgotScreen';
import { redirectIfSignedIn } from '@/features/auth/guards';

export const Route = createFileRoute('/auth/forgot')({ beforeLoad: () => redirectIfSignedIn(), component: ForgotScreen });
