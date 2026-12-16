import { createFileRoute } from '@tanstack/react-router';
import { ProfileScreen } from '@/features/profile/ProfileScreen';

// your own profile, as your friends see it
export const Route = createFileRoute('/_app/profile')({ component: () => <ProfileScreen who="me" /> });
