import { Outlet, createFileRoute, redirect } from '@tanstack/react-router';
import { useAuth } from '@/features/auth/store';

/** The Niamind team's pages. Anyone else goes home before anything draws (and the server answers them 404). */
export const Route = createFileRoute('/_app/team')({
  beforeLoad: () => {
    if (!useAuth.getState().user?.is_staff) throw redirect({ to: '/', replace: true });
  },
  component: Outlet,
});
