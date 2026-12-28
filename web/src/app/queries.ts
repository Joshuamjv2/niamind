import { QueryClient, type Query } from '@tanstack/react-query';
import { isApiError } from '@/data/http/errors';

/** A weak moment (no signal, a server restarting) is worth asking again; an answer like "not found" isn't. */
export const askAgain = (failed: number, e: unknown) =>
  failed < 3 && !(isApiError(e) && e.status > 0 && e.status < 500 && e.status !== 408);

/** What didn't load asks again by itself when you come back to the app. */
export const onReturn = (q: Pick<Query, 'state'>) => (q.state.status === 'error' ? 'always' : false);

export const makeQueryClient = () =>
  new QueryClient({
    defaultOptions: { queries: { staleTime: 60_000, retry: askAgain, refetchOnWindowFocus: onReturn } },
  });
