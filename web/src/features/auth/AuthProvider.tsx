import { useEffect, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { startKeepAlive } from '@/data/http/keepalive';
import { startAuthSync, useAuth } from './store';

/**
 * Starts the sign-in machinery once, at the top of the app:
 * finds out who is signed in, keeps the token fresh, follows sign-ins and sign-outs in other tabs,
 * and forgets everything that was fetched for a person when they sign out.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  useEffect(() => {
    const stopSync = startAuthSync();
    const stopKeepAlive = startKeepAlive();
    void useAuth.getState().bootstrap();
    let last = useAuth.getState().status;
    const stopWatching = useAuth.subscribe((s) => {
      if (last === 'signedIn' && s.status === 'signedOut') queryClient.clear(); // someone really signed out: nothing of theirs stays in memory
      last = s.status;
    });
    return () => {
      stopWatching();
      stopKeepAlive();
      stopSync();
    };
  }, [queryClient]);

  return children;
}
