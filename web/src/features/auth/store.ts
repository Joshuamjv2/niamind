import { create } from 'zustand';
import { authApi } from '@/data/api/auth';
import type { ApiUser, AuthResponse } from '@/data/api/dto';
import { broadcast, listen } from '@/data/http/crossTab';
import { refreshAccessToken } from '@/data/http/refresh';
import {
  clearAccessToken,
  getExpiry,
  setAccessToken,
  setAccessTokenUntil,
  setSessionLostHandler,
} from '@/data/http/session';
import { isApiError } from '@/data/http/errors';
import { forgetPush, pushOff, usePush } from '@/data/push/push';
import { flush } from '@/data/journal/keeper';
import { half } from '@/data/device/half';
import { env } from '@/lib/env';

/** loading: finding out. unreachable: the server could not be reached at start-up (not the same as signed out). */
type AuthStatus = 'loading' | 'signedIn' | 'signedOut' | 'unreachable';

type AuthState = {
  status: AuthStatus;
  user: ApiUser | null;
  /** they signed in just now, rather than being signed in already when the app opened */
  fresh: boolean;
  /** Finds out who is signed in. Safe to call many times: it runs once until retry(). */
  bootstrap: () => Promise<void>;
  retry: () => Promise<void>;
  /** After a successful sign-in / sign-up / finishing a Google sign-up. */
  acceptSession: (auth: AuthResponse) => void;
  setUser: (user: ApiUser) => void;
  signOut: () => Promise<void>;
};

const DEMO_USER: ApiUser = {
  id: 'demo',
  email: 'demo@niamind.test',
  email_verified: true,
  handle: 'quiet_fox',
  display_name: 'Quiet Fox',
  profile: { bio: '', about: '', avatar_drawn: null },
};

let booting: Promise<void> | null = null;

export const useAuth = create<AuthState>((set, get) => ({
  status: 'loading',
  user: null,
  fresh: false,

  bootstrap() {
    booting ??= (async () => {
      if (env.useMocks) {
        set({ status: 'signedIn', user: DEMO_USER });
        return;
      }
      const out = await refreshAccessToken({ force: true });
      if (out.status === 'expired') {
        forgetPush();
        return void set({ status: 'signedOut', user: null });
      }
      if (out.status === 'unavailable') return void set({ status: 'unreachable', user: null });
      try {
        const user = out.user ?? (await authApi.me());
        set({ status: 'signedIn', user });
      } catch (e) {
        // me() failing with "sign in again" already signed us out; anything else means we could not reach it
        if (get().status === 'loading')
          set({ status: isApiError(e) && e.status === 401 ? 'signedOut' : 'unreachable', user: null });
      }
    })();
    return booting;
  },

  async retry() {
    booting = null;
    set({ status: 'loading' });
    await get().bootstrap();
  },

  acceptSession(auth) {
    setAccessToken(auth.access_token, auth.expires_in);
    broadcast({ type: 'token', token: auth.access_token, expiresAt: getExpiry() });
    booting = Promise.resolve();
    set({ status: 'signedIn', user: auth.user, fresh: true });
  },

  setUser: (user) => set({ user }),

  async signOut() {
    // save the last of the journal and tell the server while we still can, but never keep someone waiting to sign out
    await Promise.race([flush(), new Promise((ok) => setTimeout(ok, 2000))]);
    if (usePush.getState().on)
      await Promise.race([pushOff().catch(() => {}), new Promise((ok) => setTimeout(ok, 2000))]);
    try {
      await authApi.logout(); // ends this session on the server and clears the cookie
    } catch {
      /* offline: the cookie will simply expire; the screen should still sign out */
    }
    half.forget(get().user?.id);
    endSession(true);
  },
}));

function endSession(tellOtherTabs: boolean) {
  forgetPush();
  clearAccessToken();
  if (tellOtherTabs) broadcast({ type: 'signed_out' });
  booting = Promise.resolve();
  useAuth.setState({ status: 'signedOut', user: null });
}

/** Wire the HTTP layer and other tabs to the store. Returns a function that undoes it. */
export function startAuthSync(): () => void {
  setSessionLostHandler(() => {
    if (useAuth.getState().status !== 'signedOut') endSession(true);
  });
  const stop = listen((m) => {
    if (m.type === 'signed_out') endSession(false);
    else if (useAuth.getState().status === 'signedIn') setAccessTokenUntil(m.token, m.expiresAt);
  });
  return () => {
    setSessionLostHandler(() => {});
    stop();
  };
}

/** For tests. */
export function resetAuthStore(): void {
  booting = null;
  clearAccessToken();
  useAuth.setState({ status: 'loading', user: null, fresh: false });
}
