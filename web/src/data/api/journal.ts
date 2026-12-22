import { api as call, apiBytes } from '@/data/http/client';
import { ApiError } from '@/data/http/errors';
import type { Kind } from '@/data/journal/book';
import type { OldLock } from '@/data/journal/oldCode';
import { env } from '@/lib/env';

/** A copy from when journals were locked with a code before they left the phone. */
export type OldCopy = OldLock & { id: string; items: number };
export type OldItem = { id: string; seq: number; gone: boolean; data: string | null; big: boolean };
export type JournalState = { lock: boolean; open: boolean; old_copy: OldCopy | null };
export type Row = Record<string, unknown>;
export type EntryIn = { id: string; kind: Kind; row: Row | null };
export type Entry = EntryIn & { seq: number };
export type Saved = { before: number; seq: number };

/** What the server gave when the journal was opened. Only in memory: a reload closes it again. */
let key: string | null = null;
export const setJournalKey = (k: string | null) => void (key = k);
const headers = (): Record<string, string> => (key ? { 'X-Journal-Key': key } : {});
const J = '/v1/journal';
const enc = encodeURIComponent;

const real = {
  find: () => call<JournalState>(J, { headers: headers() }),
  since: (seq: number) =>
    call<{ entries: Entry[]; more: boolean }>(`${J}/entries?since=${seq}`, { headers: headers() }),
  /** `keep`: anything the account already has stays as it is */
  save: (entries: EntryIn[], keep = false) =>
    call<Saved>(`${J}/entries`, { method: 'PUT', body: { entries, keep }, headers: headers(), timeoutMs: 60_000 }),
  saveSound: (id: string, sound: Blob, secs: number, date: number, keep = false) =>
    call<Saved>(
      `${J}/recordings/${enc(id)}?secs=${Math.min(600, Math.max(1, Math.round(secs)))}&date=${Math.round(date)}&keep=${keep}`,
      { method: 'PUT', body: sound, headers: headers(), timeoutMs: 180_000 },
    ),
  sound: async (id: string) =>
    new Blob([await apiBytes(`${J}/recordings/${enc(id)}`, { headers: headers() })], { type: 'audio/mp4' }),
  open: async (word: string) => (await call<{ key: string }>(`${J}/open`, { method: 'POST', body: { word } })).key,
  lock: async (word: string) =>
    (await call<{ key: string }>(`${J}/lock`, { method: 'PUT', body: { word }, headers: headers() })).key,
  unlock: () => call<void>(`${J}/lock`, { method: 'DELETE', headers: headers() }),
  forgotCode: () => call<void>(`${J}/forgot/code`, { method: 'POST' }),
  forgot: (proof: { password: string } | { code: string }) =>
    call<void>(`${J}/forgot`, { method: 'POST', body: proof }),
  oldItems: (copy: string, seq: number) =>
    call<{ items: OldItem[]; more: boolean }>(`${J}/${enc(copy)}/items?since=${seq}`),
  oldData: (copy: string, id: string) => apiBytes(`${J}/${enc(copy)}/items/${enc(id)}/data`),
  oldDone: (copy: string) => call<void>(`${J}/${enc(copy)}`, { method: 'DELETE' }),
};

// ------------------------------------------------------------ the demo (and tests): the same rules, in memory

type Mock = {
  entries: Map<string, Entry>;
  sounds: Map<string, Blob>;
  seq: number;
  word: string | null;
  key: string;
  offline: boolean;
  password: string;
  old: { copy: OldCopy; items: Map<string, { data: string }> } | null;
};
const fresh = (): Mock => ({
  entries: new Map(),
  sounds: new Map(),
  seq: 0,
  word: null,
  key: '',
  offline: false,
  password: 'my password',
  old: null,
});
export const mockJournal: Mock = fresh();
export const resetMockJournal = () => void Object.assign(mockJournal, fresh());

const m = mockJournal;
const reach = () => {
  if (m.offline) throw new ApiError(0, 'network', "We couldn't reach Niamind.");
};
const isOpen = () => m.word === null || (!!key && key === m.key);
const opened = () => {
  reach();
  if (!isOpen()) throw new ApiError(423, 'journal_locked', 'Your journal is locked.');
};
const newKey = () => (m.key = crypto.randomUUID());
const mock: typeof real = {
  find: async () => {
    reach();
    return { lock: m.word !== null, open: isOpen(), old_copy: m.old?.copy ?? null };
  },
  since: async (seq) => {
    opened();
    return { entries: [...m.entries.values()].filter((e) => e.seq > seq).sort((a, b) => a.seq - b.seq), more: false };
  },
  save: async (entries, keep = false) => {
    opened();
    const before = m.seq;
    for (const e of entries) {
      if (keep && m.entries.has(e.id)) continue;
      if (!e.row && !m.entries.has(e.id)) continue;
      m.entries.set(e.id, structuredClone({ ...e, seq: ++m.seq }));
      if (!e.row) m.sounds.delete(e.id);
    }
    return { before, seq: m.seq };
  },
  saveSound: async (id, sound, secs, date, keep = false) => {
    opened();
    const before = m.seq;
    if (!(keep && m.entries.has(id))) {
      m.sounds.set(id, sound);
      m.entries.set(id, { id, kind: 'voices', row: { id, date, secs }, seq: ++m.seq });
    }
    return { before, seq: m.seq };
  },
  sound: async (id) => {
    opened();
    const s = m.sounds.get(id);
    if (!s) throw new ApiError(404, 'not_found', "That recording isn't there any more.");
    return s;
  },
  open: async (word) => {
    reach();
    if (m.word !== null && word !== m.word) throw new ApiError(422, 'wrong_word', "That isn't it.");
    return newKey();
  },
  lock: async (word) => {
    opened();
    m.word = word;
    return newKey();
  },
  unlock: async () => {
    opened();
    m.word = null;
  },
  forgotCode: async () => reach(),
  forgot: async (proof) => {
    reach();
    if ('password' in proof ? proof.password !== m.password : proof.code !== '123456')
      throw 'password' in proof
        ? new ApiError(401, 'invalid_credentials', 'That is not your current password.')
        : new ApiError(400, 'code_invalid', 'That code did not work. Ask for a new one and try again.');
    m.word = null;
  },
  oldItems: async () => {
    reach();
    return {
      items: [...(m.old?.items ?? [])].map(([id, i], n) => ({ id, seq: n + 1, gone: false, data: i.data, big: false })),
      more: false,
    };
  },
  oldData: async () => new Uint8Array(),
  oldDone: async () => {
    reach();
    m.old = null;
  },
};

export const journalApi = env.mockData ? mock : real;
