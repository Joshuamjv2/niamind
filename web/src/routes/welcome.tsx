import { createFileRoute } from '@tanstack/react-router';
import { requireSignedIn } from '@/features/auth/guards';
import { WelcomeScreen } from '@/features/onboarding/WelcomeScreen';

/** First steps after signing up: pick a few spaces, then step into a room that is on. */
export const Route = createFileRoute('/welcome')({
  beforeLoad: ({ location }) => requireSignedIn(location),
  component: WelcomeScreen,
});
