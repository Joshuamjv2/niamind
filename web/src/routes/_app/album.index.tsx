import { createFileRoute, redirect } from '@tanstack/react-router';

// your own album lives in your journal now (friends' albums stay at /album/<id>)
export const Route = createFileRoute('/_app/album/')({
  beforeLoad: () => {
    throw redirect({ to: '/journal', search: { tab: 'album' }, replace: true });
  },
});
