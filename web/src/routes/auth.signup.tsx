import { createFileRoute } from '@tanstack/react-router';
import { SignupScreen } from '@/features/auth/screens/SignupScreen';
import { redirectIfSignedIn } from '@/features/auth/guards';

export const Route = createFileRoute('/auth/signup')({
  beforeLoad: () => redirectIfSignedIn(),
  component: SignupScreen,
});
