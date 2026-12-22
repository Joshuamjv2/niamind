import { Outlet, createRootRouteWithContext } from '@tanstack/react-router';
import type { QueryClient } from '@tanstack/react-query';
import { Toasts } from '@/ui';
import { JournalGate } from '@/features/journal/WhoseJournal';
import { NotFound } from '@/app/NotFound';

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: () => (
    <>
      <JournalGate>
        <Outlet />
      </JournalGate>
      <Toasts />
    </>
  ),
  notFoundComponent: NotFound,
});
