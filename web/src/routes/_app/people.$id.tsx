import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { ProfileScreen } from '@/features/profile/ProfileScreen';

function Profile() {
  const { id } = Route.useParams();
  return <ProfileScreen key={id} who={id} />;
}

export const Route = createFileRoute('/_app/people/$id')({
  validateSearch: z.object({ tab: z.enum(['posts', 'album']).optional().catch(undefined) }),
  component: Profile,
});
