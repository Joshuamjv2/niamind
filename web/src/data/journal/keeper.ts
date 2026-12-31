import { create } from 'zustand';
import { journalApi, setJournalKey, type Entry, type EntryIn, type OldCopy, type Saved } from '@/data/api/journal';
import { ApiError, isApiError } from '@/data/http/errors';
import { arrived, book, closeBook, listen, shelf, soundOf, soundsFrom, type Kind } from './book';

/**
 * Keeps your journal: brings it from your account when you're here, and saves every change by itself.
 *
 * What hasn't been saved yet waits in this browser (`niamind.unsaved…`) and goes as soon as it can, so closing the
 * app on a bad connection loses nothing. If you put a lock on your journal, it closes after a few minutes away.
 */

/** offline: we couldn't fetch it yet; what you write is still kept, and saved later. */
type Status = 'none' | 'loading' | 'ready' | 'locked' | 'offline';
type State = { status: Status; /** they put a lock on it */ lock: boolean; full: boolean; oldCopy: OldCopy | null };
const START: State = { status: 'none', lock: false, full: false, oldCopy: null };
export const useJournal = create<State>(() => START);
const set = useJournal.setState;
const now = () => useJournal.getState();

/** Swapped in tests. */
export const timing = { saveMs: 400, awayMs: 5 * 60_000, refreshMs: 5 * 60_000, retryMs: 5000 };

let user: string | null = null;
let session = 0; // a new number each time someone comes, goes or locks: late answers from before are ignored
let seq = 0;
type Waiting = Map<string, { kind: Kind; row: EntryIn['row'] }>;
let waiting: Waiting = new Map();
let timer: ReturnType<typeof setTimeout> | undefined;

// ---------------------------------------------------------------- what hasn't been saved yet

const PREFIX = 'niamind.unsaved.';
const tab = crypto.randomUUID();
const spot = () => `${PREFIX}${user}.${tab}`;
function noteDown() {
  try {
    if (waiting.size) localStorage.setItem(spot(), JSON.stringify([...waiting]));
    else localStorage.removeItem(spot());
  } catch {
    /* full or off: it's still in memory, and on its way */
  }
}
/** Left by a page that closed before it could save. */
function pickUp() {
  try {
    for (const k of Object.keys(localStorage)) {
      if (!k.startsWith(`${PREFIX}${user}.`)) continue;
      for (const [id, e] of JSON.parse(localStorage.getItem(k) ?? '[]') as [
        string,
        { kind: Kind; row: EntryIn['row'] },
      ][])
        if (!waiting.has(id)) waiting.set(id, e);
      localStorage.removeItem(k);
    }
  } catch {
    /* nothing readable there */
  }
  for (const [id, e] of waiting) shelf(e.kind).bring(id, e.row);
  noteDown();
}

listen((kind, id) => {
  if (!user || now().status === 'locked') return;
  waiting.set(id, { kind, row: shelf(kind).get(id) ?? null });
  noteDown();
  soon();
});
const soon = (ms = timing.saveMs) => {
  clearTimeout(timer);
  timer = setTimeout(() => void flush(), ms);
};

// ---------------------------------------------------------------- saving

let sending: Promise<boolean> | null = null;
/** Save what's waiting. True when nothing is left to save. */
export function flush(): Promise<boolean> {
  clearTimeout(timer);
  sending ??= send().finally(() => (sending = null));
  return sending;
}

async function send(): Promise<boolean> {
  const mine = session;
  const stuck = new Set<string>();
  while (mine === session && user && ['ready', 'offline', 'loading'].includes(now().status)) {
    if (now().status !== 'ready') return false; // fetching it comes first; load() saves right after
    const next = [...waiting].filter(([id]) => !stuck.has(id) && !uploading.has(id));
    if (!next.length) return !waiting.size;
    // a recording goes on its own, before any page that has it
    const sound = next.find(([, e]) => e.kind === 'voices' && e.row);
    const some = sound ? [sound] : next.slice(0, 100);
    try {
      let r: Saved;
      if (sound) {
        const [id, e] = sound;
        const blob = soundOf(id);
        if (!blob) {
          waiting.delete(id); // the page closed before its sound was saved: there's nothing to send
          noteDown();
          continue;
        }
        r = await journalApi.saveSound(id, blob, Number(e.row!.secs), Number(e.row!.date));
      } else r = await journalApi.save(some.map(([id, e]) => ({ id, ...e })));
      if (mine !== session) return false;
      for (const [id, e] of some) if (waiting.get(id) === e) waiting.delete(id); // not if it changed meanwhile
      noteDown();
      if (r.before === seq) seq = r.seq;
      else await fetchNew(mine);
      if (now().full) set({ full: false });
    } catch (e) {
      if (mine !== session) return false;
      if (isApiError(e) && e.code === 'journal_locked') {
        shut();
        return false;
      }
      if (isApiError(e) && e.status >= 400 && e.status < 500 && ![401, 408, 429].includes(e.status)) {
        if (e.code === 'journal_full') {
          set({ full: true });
          return false;
        }
        // one thing it won't take must not hold up the rest: try them one by one
        if (some.length > 1) for (const one of some) await alone(one, stuck, mine);
        else stuck.add(some[0]![0]);
        continue;
      }
      soon(timing.retryMs);
      return false;
    }
  }
  return false;
}
async function alone([id, e]: [string, { kind: Kind; row: EntryIn['row'] }], stuck: Set<string>, mine: number) {
  try {
    await journalApi.save([{ id, ...e }]);
    if (mine === session && waiting.get(id) === e) waiting.delete(id);
    noteDown();
  } catch {
    stuck.add(id);
  }
}

/** A recording is saved before you're told it is: its sound can't wait in the browser like words can. */
async function saveSound(id: string): Promise<void> {
  const row = book.voices.get(id);
  const blob = soundOf(id);
  if (!user) return; // nobody's journal is being kept (some tests)
  if (now().status !== 'ready' || !row || !blob) throw new ApiError(0, 'network', "We couldn't reach Niamind.");
  const mine = session;
  uploading.add(id);
  try {
    const r = await journalApi.saveSound(id, blob, row.secs, row.date);
    if (mine !== session) return;
    waiting.delete(id);
    noteDown();
    if (r.before === seq) seq = r.seq;
  } finally {
    uploading.delete(id);
  }
}
const uploading = new Set<string>();
soundsFrom((id) => journalApi.sound(id), saveSound);

// ---------------------------------------------------------------- bringing it here

function take(e: Entry) {
  if (!waiting.has(e.id)) shelf(e.kind).bring(e.id, e.row); // changed here since: ours is about to be saved
  seq = Math.max(seq, e.seq);
}
async function fetchNew(mine: number) {
  for (;;) {
    const page = await journalApi.since(seq);
    if (mine !== session) return;
    page.entries.forEach(take);
    if (page.entries.length) arrived();
    if (!page.more) return;
  }
}

async function load(): Promise<void> {
  const mine = session;
  try {
    const j = await journalApi.find();
    if (mine !== session) return;
    set({ lock: j.lock, oldCopy: j.old_copy });
    if (!j.open) return shut();
    pickUp();
    await fetchNew(mine);
    if (mine !== session) return;
    set({ status: 'ready' });
    arrived();
    if (waiting.size) void flush();
  } catch (e) {
    if (mine !== session) return;
    if (isApiError(e) && e.code === 'journal_locked') return shut();
    if (now().status !== 'ready') set({ status: 'offline' });
    clearTimeout(again);
    again = setTimeout(() => void refresh(), timing.retryMs * 3);
  }
}
let again: ReturnType<typeof setTimeout> | undefined;
let loading: Promise<void> | null = null;
/** Anything new from another device; or the whole journal, if it isn't here yet. */
export function refresh(): Promise<void> {
  if (!user || now().status === 'locked') return Promise.resolve();
  loading ??= load().finally(() => (loading = null));
  return loading;
}

// ---------------------------------------------------------------- the lock

const closing = new Set<() => unknown>();
/** Something half-written to put away before the journal closes. */
export const beforeClosing = (fn: () => unknown) => void closing.add(fn);

function shut() {
  setJournalKey(null);
  session += 1;
  loading = null;
  waiting = new Map(); // still written down in this browser, and saved once it's open
  seq = 0;
  closeBook();
  set({ status: 'locked', lock: true });
}
/** Close it now. */
export async function lockNow(): Promise<void> {
  if (!now().lock || now().status === 'locked') return;
  for (const fn of closing) fn();
  await Promise.race([flush(), new Promise((ok) => setTimeout(ok, 3000))]);
  shut();
}
async function reopen() {
  session += 1;
  // it stays "locked" until the pages are here, so the lock gives way to them once, with nothing empty in between
  loading = load().finally(() => (loading = null));
  await loading;
}
export async function openLock(word: string): Promise<void> {
  setJournalKey(await journalApi.open(word));
  await reopen();
}
/** A first lock, or another one. It stays open here. */
export async function putLock(word: string): Promise<void> {
  setJournalKey(await journalApi.lock(word));
  set({ lock: true });
}
export async function takeLockOff(): Promise<void> {
  await journalApi.unlock();
  setJournalKey(null);
  set({ lock: false });
}
export async function forgotLock(proof: { password: string } | { code: string }): Promise<void> {
  await journalApi.forgot(proof);
  await reopen();
}

// ---------------------------------------------------------------- someone comes and goes

/** Keep someone's journal while they're signed in. Returns a function that stops. */
export function keepJournal(who: string): () => void {
  user = who;
  session += 1;
  seq = 0;
  set({ ...START, status: 'loading' });
  void refresh();
  let left = 0;
  let away: ReturnType<typeof setTimeout> | undefined;
  const seen = () => {
    clearTimeout(away);
    if (document.visibilityState === 'hidden') {
      left = Date.now();
      if (waiting.size) void flush();
      away = setTimeout(() => void lockNow(), timing.awayMs);
      return;
    }
    // phones stop timers while the app is in the background
    if (left && now().lock && Date.now() - left > timing.awayMs) void lockNow();
    else void refresh();
    left = 0;
  };
  const back = () => void refresh();
  document.addEventListener('visibilitychange', seen);
  window.addEventListener('online', back);
  const every = setInterval(() => document.visibilityState === 'visible' && back(), timing.refreshMs);
  return () => {
    document.removeEventListener('visibilitychange', seen);
    window.removeEventListener('online', back);
    clearInterval(every);
    clearTimeout(away);
    clearTimeout(again);
    clearTimeout(timer);
    session += 1;
    user = null;
    seq = 0;
    loading = null;
    waiting = new Map();
    setJournalKey(null);
    closeBook();
    set(START);
  };
}
