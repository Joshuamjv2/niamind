import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { ProfileScreen } from '@/features/profile/ProfileScreen';

// your own profile, as your friends see it (and, for you alone, the posts you kept)
export const Route = createFileRoute('/_app/profile')({
  validateSearch: z.object({ tab: z.enum(['posts', 'album', 'kept']).optional().catch(undefined) }),
  component: () => <ProfileScreen who="me" />,
});
