import { env } from '@/lib/env';
import { api } from '../http/client';
import type {
  ApiIdentities,
  ApiSession,
  ApiUser,
  AuthResponse,
  HandleCheck,
  LoginInput,
  OAuthCompleteInput,
  OAuthPending,
  OAuthProvider,
  OAuthProviderId,
  SignupInput,
} from './dto';

const none = { auth: 'none' } as const;

export const authApi = {
  signup: (body: SignupInput) => api<AuthResponse>('/v1/auth/signup', { method: 'POST', body, ...none }),
  /** `two_step`: the password was right, and the 6 digits come next (the team only) */
  login: (body: LoginInput) =>
    api<AuthResponse | { two_step: true }>('/v1/auth/login', { method: 'POST', body, ...none }),
  logout: () => api<void>('/v1/auth/logout', { method: 'POST', ...none }),
  sessions: () => api<ApiSession[]>('/v1/auth/sessions'),
  endSessions: (ids: string[]) => api<void>('/v1/auth/sessions/end', { method: 'POST', body: { ids } }),
  endOtherSessions: () => api<void>('/v1/auth/sessions/end-others', { method: 'POST' }),
  forgot: (email: string) =>
    api<{ message: string }>('/v1/auth/password/forgot', { method: 'POST', body: { email }, ...none }),
  reset: (body: { email: string; code: string; new_password: string }) =>
    api<void>('/v1/auth/password/reset', { method: 'POST', body, ...none }),
  changePassword: (body: { current_password: string; new_password: string }) =>
    api<AuthResponse>('/v1/auth/password/change', { method: 'POST', body }),
  /** `ifNeeded`: not when the last code still works */
  sendVerifyCode: (ifNeeded = false) =>
    api<{ message: string }>(`/v1/auth/email/send-code${ifNeeded ? '?if_needed=true' : ''}`, { method: 'POST' }),
  /** a mistyped address, before it's confirmed */
  correctEmail: (email: string) => api<ApiUser>('/v1/auth/email/correct', { method: 'POST', body: { email } }),
  verifyEmail: (code: string) => api<ApiUser>('/v1/auth/email/verify', { method: 'POST', body: { code } }),
  me: () => api<ApiUser>('/v1/me'),
  /** spaces with people in them that only you look after */
  onlyKeeperOf: () => api<{ id: string; title: string }[]>('/v1/me/delete'),
  /** hidden and signed out at once; gone at `goes_at`, unless you sign in and keep it before then */
  deleteAccount: (password: string) =>
    api<{ goes_at: string }>('/v1/me/delete', { method: 'POST', body: { password } }),
  updateProfile: (body: {
    display_name?: string;
    bio?: string;
    about?: string;
    link?: string;
    avatar_drawn?: Record<string, string> | null;
    posts_shareable?: boolean;
    timezone?: string;
  }) => api<ApiUser>('/v1/me/profile', { method: 'PATCH', body }),
  checkHandle: (h: string, signal?: AbortSignal) =>
    api<HandleCheck>(`/v1/handles/check?h=${encodeURIComponent(h)}`, { ...none, signal }),

  providers: () => api<OAuthProvider[]>('/v1/auth/oauth/providers', none),
  /** The address the "Continue with Google" button goes to (a normal link, not a fetch). */
  oauthStartUrl: (id: OAuthProviderId, returnTo?: string) =>
    `${env.apiUrl}/v1/auth/oauth/${id}/start${returnTo ? `?return_to=${encodeURIComponent(returnTo)}` : ''}`,
  oauthPending: () => api<OAuthPending>('/v1/auth/oauth/pending', none),
  oauthComplete: (body: OAuthCompleteInput) =>
    api<AuthResponse>('/v1/auth/oauth/complete', { method: 'POST', body, ...none }),
  identities: () => api<ApiIdentities>('/v1/me/identities'),
  unlink: (id: OAuthProviderId) => api<void>(`/v1/me/identities/${id}`, { method: 'DELETE' }),
  link: (id: OAuthProviderId, returnTo?: string) =>
    api<{ url: string }>(`/v1/auth/oauth/${id}/link${returnTo ? `?return_to=${encodeURIComponent(returnTo)}` : ''}`, {
      method: 'POST',
    }),
};
