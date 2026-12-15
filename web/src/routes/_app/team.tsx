import { createFileRoute, redirect } from '@tanstack/react-router';
import { useAuth } from '@/features/auth/store';
import { TeamScreen } from '@/features/team/TeamScreen';

/** The Niamind team's page. Anyone else goes home before anything draws (and the server answers them 404). */
export const Route = createFileRoute('/_app/team')({
  beforeLoad: () => {
    if (!useAuth.getState().user?.is_staff) throw redirect({ to: '/', replace: true });
  },
  component: TeamScreen,
});
