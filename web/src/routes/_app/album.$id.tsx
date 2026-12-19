import { createFileRoute, redirect } from '@tanstack/react-router';

// a friend's album is on their profile now
export const Route = createFileRoute('/_app/album/$id')({
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/people/$id', params: { id: params.id }, search: { tab: 'album' }, replace: true });
  },
});
