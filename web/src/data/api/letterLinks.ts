import { env } from '@/lib/env';
import { api as call } from '../http/client';
import type { MadeEmoji } from './emojis';
import type { PaperTint, LetterStyle } from '@/paper';

/** A letter you sealed for someone who isn't on Niamind yet, while its link still works. */
export type LetterLink = { id: string; name: string; url: string; expires_at: string; emailed: boolean };
/** What they read, before they have an account. */
export type OpenedLetter = {
  writer: string;
  name: string;
  body: string;
  paper: PaperTint;
  style: LetterStyle;
  signature: string;
  written_at: string;
  /** the name of the space they're invited to */
  space?: string | null;
  /** the pictures of the emojis in it */
  emojis?: MadeEmoji[];
};
type Words = { space?: string; name: string; body: string; paper: PaperTint; style: LetterStyle; signature: string };

export const letterLinksKey = ['letters', 'links'] as const;
const enc = encodeURIComponent;
const open = { method: 'POST', auth: 'none' } as const;
const real = {
  mine: () => call<LetterLink[]>('/v1/letter-links'),
  make: (body: Words) => call<LetterLink>('/v1/letter-links', { method: 'POST', body }),
  takeBack: (id: string) => call<void>(`/v1/letter-links/${enc(id)}`, { method: 'DELETE' }),
  email: (id: string, email: string) =>
    call<void>(`/v1/letter-links/${enc(id)}/email`, { method: 'POST', body: { email } }),
  open: (code: string) => call<OpenedLetter>(`/v1/open-letters/${enc(code)}`, open),
  report: (code: string, reason: string, note: string) =>
    call<void>(`/v1/open-letters/${enc(code)}/report`, { ...open, body: { reason, note } }),
  /** You're signed in and it was for you. Who to write back to. */
  claim: (code: string) =>
    call<{ to: string; space?: string | null }>(`/v1/open-letters/${enc(code)}/claim`, { method: 'POST' }),
};

/** Pretend ones, for tests and the demo. */
let made: (LetterLink & Words)[] = [];
export const resetMockLinks = () => void (made = []);
const pretend: typeof real = {
  mine: () => Promise.resolve(made.map((x) => ({ ...x }))),
  make: (b) => {
    const code = `demo${made.length + 1}`;
    const link = {
      ...b,
      id: code,
      url: `${env.siteUrl}/letters/${code}`,
      expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      emailed: false,
    };
    made = [link, ...made];
    return Promise.resolve(link);
  },
  takeBack: (id) => Promise.resolve(void (made = made.filter((x) => x.id !== id))),
  email: (id) => Promise.resolve(void (made = made.map((x) => (x.id === id ? { ...x, emailed: true } : x)))),
  open: () =>
    Promise.resolve({
      writer: 'Amara',
      name: 'Jackson',
      body: 'I passed that rolex place today and thought of you.\n\nHow is the new job? Write back when you can.',
      paper: 'cream' as const,
      style: 'hand' as const,
      signature: 'M8 44 C14 20 20 18 24 36 C27 48 30 22 38 24 C44 26 40 44 50 38 C58 33 62 26 70 30 C78 36 84 40 96 28',
      written_at: new Date().toISOString(),
      space: 'Night owls',
    }),
  report: () => Promise.resolve(),
  claim: () => Promise.resolve({ to: 'amara', space: 'night' }),
};
export const letterLinks = env.mockData ? pretend : real;
