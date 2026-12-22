import { api as call, apiBytes } from '@/data/http/client';
import { ApiError } from '@/data/http/errors';
import { fromB64, toB64, type Lock, type Spare } from '@/data/journal/lock';
import { env } from '@/lib/env';

/** The locked copy of your journal, as the server knows it. It can't open any of this. */
export type JournalCopy = Lock & { id: string; spare: Spare | null; seq: number; items: number; updated_at: string };
export type LockedItem = { id: string; seq: number; gone: boolean; data: string | null; big: boolean };
export type Saved = { before: number; seq: number; seqs: Record<string, number> };
type Bytes = Uint8Array<ArrayBuffer>;

const at = (copy: string) => `/v1/journal/${encodeURIComponent(copy)}`;

const real = {
  find: async () => (await call<{ copy: JournalCopy | null }>('/v1/journal')).copy,
  start: (lock: Lock) => call<JournalCopy>('/v1/journal', { method: 'POST', body: lock }),
  changeCode: (copy: string, lock: Lock) => call<void>(`${at(copy)}/code`, { method: 'PUT', body: lock }),
  /** the password goes along only so the server can check it's right; it isn't kept */
  keepSpare: (copy: string, spare: Spare, password: string) => call<void>(`${at(copy)}/spare`, { method: 'PUT', body: { ...spare, password } }),
  stop: (copy: string) => call<void>(at(copy), { method: 'DELETE' }),
  since: (copy: string, seq: number) => call<{ items: LockedItem[]; more: boolean }>(`${at(copy)}/items?since=${seq}`),
  save: (copy: string, items: { id: string; data: string | null }[]) => call<Saved>(`${at(copy)}/items`, { method: 'POST', body: { items }, timeoutMs: 60_000 }),
  saveBig: (copy: string, id: string, data: Bytes) =>
    call<Saved>(`${at(copy)}/items/${encodeURIComponent(id)}`, { method: 'PUT', body: new Blob([data], { type: 'application/octet-stream' }), timeoutMs: 180_000 }),
  read: (copy: string, id: string) => apiBytes(`${at(copy)}/items/${encodeURIComponent(id)}/data`),
};

// ------------------------------------------------------------ the demo (and tests): the same rules, in memory

type Held = { copy: JournalCopy; items: Map<string, { seq: number; data: string | null; big: boolean }> };
export const mockJournal: { held: Held | null; offline: boolean; password: string } = { held: null, offline: false, password: 'my password' };

function held(copy?: string): Held {
  if (mockJournal.offline) throw new ApiError(0, 'network', "We couldn't reach Niamind.");
  if (!mockJournal.held || (copy && mockJournal.held.copy.id !== copy)) throw new ApiError(404, 'not_found', "That copy of your journal isn't here any more.");
  return mockJournal.held;
}
function put(h: Held, items: { id: string; data: string | null }[], big = false): Saved {
  const before = h.copy.seq;
  const seqs: Record<string, number> = {};
  for (const i of items) {
    seqs[i.id] = ++h.copy.seq;
    h.items.set(i.id, { seq: h.copy.seq, data: i.data, big });
  }
  h.copy.updated_at = new Date().toISOString();
  return { before, seq: h.copy.seq, seqs };
}
const mock: typeof real = {
  find: async () => {
    if (mockJournal.offline) held();
    const h = mockJournal.held;
    return h ? { ...h.copy, items: [...h.items.values()].filter((i) => i.data !== null).length } : null;
  },
  start: async (lock) => {
    if (mockJournal.offline) held();
    if (mockJournal.held) throw new ApiError(409, 'copy_exists', 'Your account already keeps a copy of your journal.');
    mockJournal.held = { copy: { ...lock, id: crypto.randomUUID(), spare: null, seq: 0, items: 0, updated_at: new Date().toISOString() }, items: new Map() };
    return { ...mockJournal.held.copy };
  },
  changeCode: async (copy, lock) => void Object.assign(held(copy).copy, lock),
  keepSpare: async (copy, spare, password) => {
    const h = held(copy);
    if (password !== mockJournal.password) throw new ApiError(401, 'invalid_credentials', 'That is not your current password.');
    h.copy.spare = spare;
  },
  stop: async (copy) => {
    held(copy);
    mockJournal.held = null;
  },
  since: async (copy, seq) => ({
    items: [...held(copy).items].filter(([, i]) => i.seq > seq).sort((a, b) => a[1].seq - b[1].seq).map(([id, i]) => ({ id, seq: i.seq, gone: i.data === null, data: i.big ? null : i.data, big: i.big && i.data !== null })),
    more: false,
  }),
  save: async (copy, items) => put(held(copy), items),
  saveBig: async (copy, id, data) => put(held(copy), [{ id, data: toB64(data) }], true),
  read: async (copy, id) => fromB64(held(copy).items.get(id)?.data ?? ''),
};

export const journalApi = env.mockData ? mock : real;
