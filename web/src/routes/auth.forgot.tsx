import { createFileRoute } from '@tanstack/react-router';
import { ForgotScreen } from '@/features/auth/screens/ForgotScreen';

// open to someone signed in too: "It wasn't me" in an email leads here, on the phone they're signed in on
export const Route = createFileRoute('/auth/forgot')({ component: ForgotScreen });
