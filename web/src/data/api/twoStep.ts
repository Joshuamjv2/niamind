import { api } from '../http/client';
import type { AuthResponse } from './dto';

/** `on`: their app is set up. `open`: this session gave its code in the last 30 days, so the Team page opens. */
export type TwoStepStatus = { on: boolean; open: boolean; codes_left: number };
/** `qr`: the square code, a string of 0s and 1s per row */
export type TwoStepStart = { secret: string; uri: string; qr: string[] };

const P = '/v1/auth/two-step';
export const twoStepKey = ['admin', 'two-step'] as const;

/** Two-step sign-in, for the Niamind team. The server answers 404 to anyone else. */
export const twoStepApi = {
  status: () => api<TwoStepStatus>(P),
  /** `code`: only when it's on already (moving to a new phone) */
  start: (code?: string) => api<TwoStepStart>(`${P}/start`, { method: 'POST', body: code ? { code } : {} }),
  /** the first code from the app turns it on. `codes`: the backup codes, only the first time */
  confirm: (code: string) =>
    api<{ auth: AuthResponse; codes: string[] }>(`${P}/confirm`, { method: 'POST', body: { code } }),
  newCodes: async (code: string) =>
    (await api<{ codes: string[] }>(`${P}/codes`, { method: 'POST', body: { code } })).codes,
  /** after the password was right: 6 digits, or a backup code */
  signIn: (code: string, trust: boolean) =>
    api<AuthResponse>(`${P}/sign-in`, { method: 'POST', body: { code, trust }, auth: 'none' }),
  /** signed in, but the last code was over 30 days ago */
  again: (code: string, trust: boolean) => api<AuthResponse>(`${P}/again`, { method: 'POST', body: { code, trust } }),
  reset: (handle: string, code: string) =>
    api<void>(`/v1/admin/team/${encodeURIComponent(handle.replace(/^@/, ''))}/two-step/reset`, {
      method: 'POST',
      body: { code },
    }),
};
