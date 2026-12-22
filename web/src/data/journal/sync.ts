import { create } from 'zustand';
import type { Table } from 'dexie';
import { journalApi, type JournalCopy, type LockedItem } from '@/data/api/journal';
import { deviceDb, type Copied } from '@/data/device/db';
import { isApiError } from '@/data/http/errors';
import { fromB64, lockKey, lockSpare, newKey, openKey, openSpare, pack, readCode, seal, toB64, unpack, unseal, type Inside } from './lock';

/**
 * Keeping the journal on this device and its locked copy in step.
 *
 * There's no list of "changes to send". Each round compares what's here with fingerprints of what was last copied
 * (the `copied` table), so nothing is missed however a page was written, changed or removed. If the same thing
 * changed on two devices, this device's version is kept and sent. If the browser clears its storage, the
 * fingerprints go with it, so an emptied browser can never look like someone deleting their journal.
 */

type Bytes = Uint8Array<ArrayBuffer>;
/** What this device remembers about the copy. It sits beside the journal itself, which is just as readable here. */
type Mine = { copy: string; user: string; key: Bytes; code: string; salt: string; seq: number; at: number | null };
const MINE = 'journal.copy';
const SHOWN = 'affirmation.shown'; // the note to self pinned to Home: the one setting that travels too

type T = 'journal' | 'drafts' | 'quick' | 'todos' | 'affirmations' | 'voices' | 'album';
const TABLES: T[] = ['journal', 'drafts', 'quick', 'todos', 'affirmations', 'voices', 'album'];
const BLOB: Partial<Record<T, string>> = { voices: 'blob', album: 'blob', affirmations: 'voice' };
const table = (t: T) => deviceDb[t] as unknown as Table<Record<string, unknown>, string>;
const SMALL = 40_000; // bytes; the server takes up to 64 KB with the rest

/** off: only on this device. on: this device has it open. locked: there's a copy, not opened here yet. */
export type CopyStatus = 'unknown' | 'off' | 'on' | 'locked';
export type CopyProblem = 'offline' | 'full' | 'failed' | null;
export type Progress = { done: number; total: number; what: 'writing' | 'recordings' } | null;
type State = { status: CopyStatus; at: number | null; progress: Progress; problem: CopyProblem; busy: boolean; /** their password opens the copy too */ spare: boolean };
const START: State = { status: 'unknown', at: null, progress: null, problem: null, busy: false, spare: false };
export const useJournalCopy = create<State>(() => START);
const set = useJournalCopy.setState;

const mine = async (user: string) => {
  const m = (await deviceDb.kv.get(MINE))?.value as Mine | undefined;
  return m?.user === user ? m : undefined;
};
const remember = (m: Mine) => deviceDb.kv.put({ key: MINE, value: m });
/** Forget the copy, not the journal. */
const letGo = () =>
  deviceDb.transaction('rw', deviceDb.kv, deviceDb.copied, async () => {
    await deviceDb.kv.delete(MINE);
    await deviceDb.copied.clear();
  });

/** Has anything been written in this browser? */
export async function hasWriting(): Promise<boolean> {
  for (const t of TABLES) if (await table(t).count()) return true;
  return false;
}

// ------------------------------------------------------------------------------- what's here, ready to lock

type Here = { id: string; inside: Inside; blob: Blob | null; print: string };

async function describe(t: T | 'kv', id: string, whole: Record<string, unknown>): Promise<Here> {
  const field = t === 'kv' ? undefined : BLOB[t];
  const blob = field && whole[field] instanceof Blob ? (whole[field] as Blob) : null;
  const row = Object.fromEntries(Object.entries(whole).filter(([k, v]) => k !== field && v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)));
  const inside: Inside = { t, row, ...(blob ? { blob: { field: field!, type: blob.type } } : {}) };
  // recordings never change once made, so their size is enough
  const words = new TextEncoder().encode(JSON.stringify(inside) + (blob?.size ?? ''));
  return { id, inside, blob, print: toB64(new Uint8Array(await crypto.subtle.digest('SHA-256', words))) };
}
async function oneHere(t: string, id: string): Promise<Here | null> {
  if (t === 'kv') {
    const kv = await deviceDb.kv.get(SHOWN);
    return kv ? describe('kv', id, { ...kv }) : null;
  }
  const row = await table(t as T).get(id);
  return row ? describe(t as T, id, row) : null;
}
async function allHere(): Promise<Here[]> {
  const out: Here[] = [];
  for (const t of TABLES) for (const row of await table(t).toArray()) out.push(await describe(t, String(row.id), row));
  const shown = await oneHere('kv', 'shown');
  if (shown) out.push(shown);
  return out;
}

// ------------------------------------------------------------------------------------------- one round

const about = (m: Mine, id: string) => `${m.copy}:${id}`;

async function take(m: Mine, i: LockedItem) {
  const had = await deviceDb.copied.get(i.id);
  if (had && had.seq >= i.seq) return; // our own, coming back
  if (i.gone) {
    if (!had) return;
    const here = await oneHere(had.t, i.id);
    if (here && here.print !== had.print) return void (await deviceDb.copied.delete(i.id)); // changed here since: keep it, and send it again
    if (had.t === 'kv') await deviceDb.kv.delete(SHOWN);
    else await table(had.t as T).delete(i.id);
    await deviceDb.copied.delete(i.id);
    return;
  }
  let open: ReturnType<typeof unpack>;
  try {
    const locked = i.data !== null ? fromB64(i.data) : await journalApi.read(m.copy, i.id);
    open = unpack(await unseal(m.key, locked, about(m, i.id)));
  } catch (e) {
    if (isApiError(e) && e.status !== 404) throw e; // the connection: try the whole round again later
    return; // removed or replaced while we read (word of that is on its way), or damaged: never let one thing block the rest
  }
  const { inside, blob } = open;
  const { t, row } = inside;
  if (t !== 'kv' && !TABLES.includes(t as T)) return; // a kind of thing this version of Niamind doesn't know
  const whole = inside.blob ? { ...row, [inside.blob.field]: new Blob([blob], { type: inside.blob.type }) } : row;
  const theirs = await describe(t as T | 'kv', i.id, whole);
  const here = await oneHere(t, i.id);
  // changed on this device too: ours stays, and goes up in this same round
  const ours = here && here.print !== theirs.print && here.print !== had?.print;
  if (!ours) {
    if (t === 'kv') await deviceDb.kv.put(whole as { key: string; value: unknown });
    else await table(t as T).put(whole);
  }
  await deviceDb.copied.put({ id: i.id, t, print: theirs.print, seq: i.seq });
}

async function bringDown(m: Mine) {
  for (;;) {
    const page = await journalApi.since(m.copy, m.seq);
    for (const [n, i] of page.items.entries()) {
      if (page.items.length > 5) set({ progress: { done: n, total: page.items.length, what: i.big ? 'recordings' : 'writing' } });
      await take(m, i);
    }
    const last = page.items.at(-1);
    if (last) {
      m.seq = last.seq;
      await remember(m);
    }
    if (!page.more) return;
  }
}

async function sendUp(m: Mine) {
  const here = await allHere();
  const had = new Map((await deviceDb.copied.toArray()).map((c) => [c.id, c]));
  const changed = here.filter((h) => had.get(h.id)?.print !== h.print);
  const ids = new Set(here.map((h) => h.id));
  const gone = [...had.values()].filter((c) => !ids.has(c.id));
  const small = changed.filter((h) => !h.blob);
  const big = changed.filter((h) => h.blob);

  const saved = async (r: { before: number; seq: number; seqs: Record<string, number> }, kept: Here[], dropped: Copied[] = []) => {
    await deviceDb.copied.bulkPut(kept.map((h) => ({ id: h.id, t: h.inside.t, print: h.print, seq: r.seqs[h.id] ?? r.seq })));
    await deviceDb.copied.bulkDelete(dropped.map((c) => c.id));
    if (r.before === m.seq) m.seq = r.seq; // nobody else wrote in between, so there's nothing of theirs to fetch
    await remember(m);
  };

  const total = small.length + gone.length;
  let done = 0;
  let batch: { h: Here; data: Bytes }[] = [];
  let weight = 0;
  const flush = async () => {
    if (!batch.length) return;
    const now = batch;
    batch = [];
    weight = 0;
    await saved(await journalApi.save(m.copy, now.map((b) => ({ id: b.h.id, data: toB64(b.data) }))), now.map((b) => b.h));
    done += now.length;
    if (total > 1) set({ progress: { done, total, what: 'writing' } });
  };
  if (total > 1) set({ progress: { done: 0, total, what: 'writing' } });
  for (const h of small) {
    const data = await seal(m.key, pack(h.inside), about(m, h.id));
    if (data.length > SMALL) await saved(await journalApi.saveBig(m.copy, h.id, data), [h]);
    else {
      batch.push({ h, data });
      weight += data.length;
      if (batch.length >= 50 || weight > 400_000) await flush();
    }
  }
  await flush();
  for (let i = 0; i < gone.length; i += 50) {
    const some = gone.slice(i, i + 50);
    await saved(await journalApi.save(m.copy, some.map((c) => ({ id: c.id, data: null }))), [], some);
  }
  for (const [n, h] of big.entries()) {
    set({ progress: { done: n, total: big.length, what: 'recordings' } });
    const data = await seal(m.key, pack(h.inside, new Uint8Array(await new Response(h.blob).arrayBuffer())), about(m, h.id));
    await saved(await journalApi.saveBig(m.copy, h.id, data), [h]);
  }
}

async function round(user: string): Promise<void> {
  const m = await mine(user);
  const copy = await journalApi.find();
  set({ spare: !!copy?.spare });
  if (!m || m.copy !== copy?.id) {
    if (m) await letGo(); // stopped, or started again, from another device
    return set({ status: copy ? 'locked' : 'off', at: null, problem: null });
  }
  set({ status: 'on', at: m.at });
  if (copy.salt !== m.salt) {
    m.code = await readCode(m.key, copy); // the code was changed on another device
    m.salt = copy.salt;
    await remember(m);
  }
  await bringDown(m);
  await sendUp(m);
  if (m.at === null) {
    // the first time: make sure everything really arrived before saying so
    const [there, sent] = [(await journalApi.find())?.items ?? 0, await deviceDb.copied.count()];
    if (there < sent) {
      await deviceDb.copied.clear();
      m.seq = 0;
      await remember(m);
      throw new Error('the copy is missing something: sending it all again');
    }
  }
  m.at = Date.now();
  await remember(m);
  set({ status: 'on', at: m.at, problem: null });
}

let running: Promise<void> | null = null;
let again = false;

/** Bring this device and the copy in step. Safe to call at any time: it never runs twice at once. */
export function syncJournal(user: string): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  const once = async () => {
    try {
      do {
        again = false;
        await round(user);
      } while (again);
    } catch (e) {
      const code = isApiError(e) ? e.code : '';
      set({ problem: code === 'journal_full' ? 'full' : isApiError(e) && (e.status === 0 || e.status === 429 || e.status >= 500) ? 'offline' : 'failed' });
      const m = await mine(user).catch(() => undefined);
      if (m) set({ status: 'on', at: m.at });
    }
  };
  set({ busy: true });
  // one tab at a time, where the browser can tell
  running = (navigator.locks ? navigator.locks.request('niamind-journal', once) : once()).then(() => {
    running = null;
    if (again) return syncJournal(user); // asked for just as we finished
    set({ busy: false, progress: null });
  });
  return running;
}

// ------------------------------------------------------------------------------------- what people choose

/** Start keeping a copy, locked with this code. Copies everything before it finishes (or pauses). */
export async function startCopy(user: string, code: string): Promise<void> {
  await running;
  const key = newKey();
  const copy = await journalApi.start(await lockKey(key, code));
  await letGo();
  await settle(user, copy, key);
  await syncJournal(user);
}

/** From here on, this device has the copy open. */
async function settle(user: string, copy: JournalCopy, key: Bytes) {
  await remember({ copy: copy.id, user, key, code: await readCode(key, copy), salt: copy.salt, seq: 0, at: null });
  set({ status: 'on', at: null, problem: null });
}

/** Open the copy on this device, with the code or (if they set that up) their password. False when it's wrong. Anything already written here is added to it. */
export async function openCopy(user: string, secret: string, by: 'code' | 'password' = 'code'): Promise<boolean> {
  await running;
  const copy = await journalApi.find();
  if (!copy) {
    set({ status: 'off' });
    return false;
  }
  const key = by === 'code' ? await openKey(copy, secret) : copy.spare && (await openSpare(copy.spare, secret));
  if (!key) return false;
  await letGo();
  await settle(user, copy, key);
  void syncJournal(user);
  return true;
}

/** The code, on a device that has the journal open. */
export const seeCode = async (user: string) => (await mine(user))?.code ?? null;

export async function changeCode(user: string, code: string): Promise<void> {
  await running;
  const m = await mine(user);
  if (!m) return;
  const lock = await lockKey(m.key, code);
  await journalApi.changeCode(m.copy, lock);
  await remember({ ...m, code: await readCode(m.key, lock), salt: lock.salt });
}

/** Let their password open the copy too. Fails with `invalid_credentials` if it isn't their password. */
export async function keepSpare(user: string, password: string): Promise<void> {
  const m = await mine(user);
  if (!m) return;
  await journalApi.keepSpare(m.copy, await lockSpare(m.key, password), password);
  set({ spare: true });
}

/** Delete the copy in the account. The journal stays here, and on any other device that has it. */
export async function stopCopy(user: string): Promise<void> {
  await running;
  const copy = await journalApi.find();
  if (copy) await journalApi.stop(copy.id);
  if (await mine(user)) await letGo();
  set({ status: 'off', at: null, problem: null });
}

/** Keep things in step while someone is signed in. Returns a function that stops. */
export function watchJournal(user: string): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const now = () => void syncJournal(user);
  const soon = () => {
    if (useJournalCopy.getState().status !== 'on') return;
    clearTimeout(timer);
    timer = setTimeout(now, 3000);
  };
  const seen = () => {
    if (document.visibilityState === 'visible') now();
    else if (timer) {
      clearTimeout(timer);
      if (useJournalCopy.getState().status === 'on') now(); // leaving the app: don't wait
    }
  };
  // a nudge only: the round itself works out what changed
  for (const t of TABLES) for (const h of ['creating', 'updating', 'deleting'] as const) table(t).hook(h).subscribe(soon as never);
  window.addEventListener('online', now);
  document.addEventListener('visibilitychange', seen);
  const every = setInterval(() => document.visibilityState === 'visible' && now(), 5 * 60_000);
  now();
  return () => {
    clearTimeout(timer);
    clearInterval(every);
    for (const t of TABLES) for (const h of ['creating', 'updating', 'deleting'] as const) table(t).hook(h).unsubscribe(soon as never);
    window.removeEventListener('online', now);
    document.removeEventListener('visibilitychange', seen);
    useJournalCopy.setState(START);
  };
}

/** For tests. */
export async function resetJournalCopy() {
  await running;
  again = false;
  set(START);
}
