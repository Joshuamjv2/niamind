import { useEffect } from 'react';
import { authApi } from '@/data/api/auth';
import { useAuth } from './store';

/** Letters arrive in the morning where you are, so the server is told when your phone's time zone is another one. */
export function useTimeZone() {
  const id = useAuth((s) => s.user?.id);
  const known = useAuth((s) => s.user?.timezone);
  useEffect(() => {
    const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!id || !known || !here || here === known) return;
    authApi.updateProfile({ timezone: here }).then(
      (user) => useAuth.getState().user?.id === user.id && useAuth.getState().setUser(user),
      () => {}, // next time the app opens
    );
  }, [id, known]);
}
