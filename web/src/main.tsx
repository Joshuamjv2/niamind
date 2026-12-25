import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createRouter, createMemoryHistory, type AnyRoute } from '@tanstack/react-router';
import '@fontsource-variable/figtree/wght.css';
import '@fontsource-variable/bricolage-grotesque/wght.css';
import '@fontsource-variable/caveat/wght.css';
import '@fontsource-variable/nunito/wght.css';
import '@fontsource-variable/fraunces/wght.css';
import '@fontsource/atkinson-hyperlegible/400.css';
import '@fontsource/atkinson-hyperlegible/700.css';
import './styles/index.css';
import { routeTree } from './routeTree.gen';
import { AuthProvider } from './features/auth/AuthProvider';
import { applyAppearance, loadAppearance } from './features/appearance/appearance';
import { Splash } from './ui/Logo';
import { Crashed } from './app/Crashed';
import { watchForProblems } from './app/crash';
import { liftSplash } from './app/boot';

// The person's theme and fonts go on before the first paint, so there is no flash of the default look.
applyAppearance(loadAppearance());

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 60_000, retry: 1, refetchOnWindowFocus: false } },
});

// A hosted preview cannot use the address bar, so it keeps the route in memory.
const history = import.meta.env.VITE_MEMORY_HISTORY ? createMemoryHistory({ initialEntries: ['/'] }) : undefined;
// While a screen gets ready (finding out who is signed in, loading its code), the logo breathes.
// It waits a moment before showing, so quick loads don't flash, and stays long enough not to flicker.
const router = createRouter({
  routeTree,
  history,
  context: { queryClient },
  defaultPreload: 'intent',
  defaultErrorComponent: Crashed,
  defaultPendingComponent: () => <Splash />,
  defaultPendingMs: 150,
  defaultPendingMinMs: 400,
});

// The app's own code loads while we find out who is signed in, instead of after; the main screens follow
// once things are quiet, so moving between them doesn't wait for code.
const load = (r: AnyRoute | undefined) => r && void Promise.resolve(router.loadRouteChunk(r)).catch(() => undefined); // offline: it tries again when opened
if (!/^\/(auth|join)\b/.test(window.location.pathname)) {
  load(router.routesById['/_app']);
  load(router.getMatchedRoutes(window.location.pathname)[0].at(-1));
  const main = ['/_app/', '/_app/out-there', '/_app/search', '/_app/circle', '/_app/updates'] as const;
  window.addEventListener('load', () => setTimeout(() => main.forEach((id) => load(router.routesById[id])), 3_000));
}

// drawn, or something went wrong: either way there's something to see. And never longer than this
router.subscribe('onRendered', liftSplash);
setTimeout(liftSplash, 12_000);

watchForProblems(() => router.state.matches.at(-1)?.routeId ?? '');

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
);
