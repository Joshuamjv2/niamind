import { createFileRoute } from '@tanstack/react-router';
import { ProfileScreen } from '@/features/profile/ProfileScreen';

function Profile() {
  const { id } = Route.useParams();
  return <ProfileScreen key={id} who={id} />;
}

export const Route = createFileRoute('/_app/people/$id')({ component: Profile });
