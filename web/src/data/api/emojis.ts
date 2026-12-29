import { env } from '@/lib/env';
import { api as call } from '../http/client';

/** An emoji somebody made. `name` is yours for it if it's in your library, else its maker's. */
export type MadeEmoji = { id: string; code: string; name: string; url: string; mine: boolean; saved: boolean };
export type EmojiLibrary = {
  /** newest first */
  emojis: MadeEmoji[];
  /** your own names for the usual ones */
  names: Record<string, string>;
  most: number;
};

const enc = encodeURIComponent;
const real = {
  library: () => call<EmojiLibrary>('/v1/emojis'),
  /** The pictures for codes seen in messages; one that's gone is left out. */
  find: (codes: string[]) => call<MadeEmoji[]>(`/v1/emojis/find?${codes.map((c) => `code=${enc(c)}`).join('&')}`),
  make: (media_id: string, name: string) => call<MadeEmoji>('/v1/emojis', { method: 'POST', body: { media_id, name } }),
  save: (code: string) => call<MadeEmoji>(`/v1/emojis/${enc(code)}/save`, { method: 'POST' }),
  rename: (code: string, name: string) =>
    call<MadeEmoji>(`/v1/emojis/${enc(code)}`, { method: 'PATCH', body: { name } }),
  /** Out of your library. One you made is gone for everyone. */
  remove: (code: string) => call<void>(`/v1/emojis/${enc(code)}`, { method: 'DELETE' }),
  /** To friends in your circle: each gets the same one once. */
  send: (code: string, to: string[]) => call<void>(`/v1/emojis/${enc(code)}/send`, { method: 'POST', body: { to } }),
  sentTo: (code: string) => call<{ people: string[] }>(`/v1/emojis/${enc(code)}/sent`).then((r) => r.people),
  /** Your own name for a usual one; empty puts the usual name back. */
  nameUsual: (emoji: string, name: string) => call<void>('/v1/emojis/names', { method: 'PUT', body: { emoji, name } }),
};

/** Pretend ones, for tests and the demo. */
const picture = (colour: string) =>
  `data:image/svg+xml,${enc(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" rx="10" fill="${colour}"/><path d="M10 25q10 9 20 0" stroke="#1B2240" stroke-width="3" fill="none"/></svg>`)}`;
const start = (): MadeEmoji[] => [
  { id: 'e1', code: 'rolex2', name: 'rolex', url: picture('#F5C242'), mine: true, saved: true },
  { id: 'e2', code: 'boda22', name: 'boda', url: picture('#CBEAE4'), mine: false, saved: false },
];
let made = start();
let names: Record<string, string> = {};
let sent: Record<string, string[]> = {};
export function resetMockEmojis() {
  made = start();
  names = {};
  sent = {};
}
const change = (code: string, patch: Partial<MadeEmoji>) => {
  made = made.map((e) => (e.code === code ? { ...e, ...patch } : e));
  return Promise.resolve(made.find((e) => e.code === code)!);
};
const pretend: typeof real = {
  library: () => Promise.resolve({ emojis: made.filter((e) => e.saved), names: { ...names }, most: 50 }),
  find: (codes) => Promise.resolve(made.filter((e) => codes.includes(e.code))),
  make: (id, name) => {
    const e = {
      id,
      code: `made${String(made.length).padStart(2, '0')}`,
      name,
      url: picture('#FBD8C4'),
      mine: true,
      saved: true,
    };
    made = [e, ...made];
    return Promise.resolve(e);
  },
  save: (code) => change(code, { saved: true }),
  rename: (code, name) => change(code, { name }),
  remove: (code) => {
    const e = made.find((x) => x.code === code);
    made = e?.mine ? made.filter((x) => x !== e) : made.map((x) => (x === e ? { ...x, saved: false } : x));
    return Promise.resolve();
  },
  send: (code, to) => {
    sent[code] = [...(sent[code] ?? []), ...to];
    return Promise.resolve();
  },
  sentTo: (code) => Promise.resolve(sent[code] ?? []),
  nameUsual: (emoji, name) => {
    if (name) names[emoji] = name;
    else delete names[emoji];
    return Promise.resolve();
  },
};
export const emojiApi = env.mockData ? pretend : real;
