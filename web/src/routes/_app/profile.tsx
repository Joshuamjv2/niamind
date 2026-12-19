import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { ProfileScreen } from '@/features/profile/ProfileScreen';

// your own profile, as your friends see it
export const Route = createFileRoute('/_app/profile')({
  validateSearch: z.object({ tab: z.enum(['posts', 'album']).optional() }),
  component: () => <ProfileScreen who="me" />,
});
