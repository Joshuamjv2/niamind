import { useLayoutEffect, useRef, useState } from 'react';
import type { Look } from '@/features/journal/look';
import type { VoiceRef } from '@/data/api/types';

/**
 * Your journal while the app is open: pages, drafts, notes, to-dos and notes to self. It's kept in your account
 * (keeper.ts brings it here and saves every change); nothing of it stays on the phone once you close the app.
 */

/** A voice note, as handed around the app. `device:<id>` is one in your journal (the name is from when they stayed on the phone). */
export type { VoiceRef };
export type VoiceNote = { id: string; date: number; secs: number };
export type JournalPage = {
  id: string;
  date: number;
  text: string;
  ctx: { roomId: string; title: string } | null;
  shared?: boolean;
  look?: Look;
  voice?: VoiceRef;
};
/** `left`: saved because you walked away mid-page (not with Save draft): Home picks it up where you left off. */
export type Draft = { id: string; date: number; text: string; look?: Look; voice?: VoiceRef; left?: boolean };
/** `pinned`: when it was pinned; pinned notes come first */
export type QuickNote = { id: string; date: number; text: string; pinned?: number };
/** once: on `date` (YYYY-MM-DD, local) at `time` (HH:MM). daily: every day at `time`. */
export type Reminder = { kind: 'once' | 'daily'; date: string; time: string } | null;
export type Todo = { id: string; date: number; text: string; done: boolean; rem: Reminder; firedKey?: string };
/** `voice`: the id of your own recording of it */
export type Affirmation = { id: string; date: number; text: string; voice?: string; voiceSecs?: number };
/** a small setting that goes along with the journal */
type Setting = { id: string; date: number; value: unknown };

export type Kind = 'journal' | 'drafts' | 'quick' | 'todos' | 'affirmations' | 'voices' | 'kv';

const watchers = new Set<() => void>();
let onChange: (kind: Kind, id: string) => void = () => undefined;
/** keeper.ts listens here, to save what changed. */
export const listen = (fn: typeof onChange) => void (onChange = fn);

function moved() {
  for (const w of watchers) w();
}

/** One kind of thing, by id. */
class Shelf<R extends { id: string; date: number }> {
  private rows = new Map<string, R>();
  constructor(readonly kind: Kind) {}
  get = (id: string): R | undefined => this.rows.get(id);
  count = () => this.rows.size;
  /** oldest first */
  toArray = (): R[] => [...this.rows.values()].sort((a, b) => a.date - b.date);
  put(row: R) {
    this.rows.set(row.id, row);
    onChange(this.kind, row.id);
    moved();
  }
  add(row: R) {
    this.put(row);
  }
  /** `undefined` takes something off */
  update(id: string, change: Partial<R>): boolean {
    const old = this.rows.get(id);
    if (!old) return false;
    const next = { ...old, ...change };
    for (const k of Object.keys(change) as (keyof R)[]) if (change[k] === undefined) delete next[k];
    this.put(next);
    return true;
  }
  delete(id: string) {
    if (!this.rows.delete(id)) return;
    onChange(this.kind, id);
    moved();
  }
  clear() {
    for (const id of [...this.rows.keys()]) this.delete(id);
  }
  /** from the account: nothing to save */
  bring(id: string, row: R | null) {
    if (row) this.rows.set(id, row);
    else this.rows.delete(id);
  }
  forget() {
    this.rows.clear();
  }
}

export const book = {
  journal: new Shelf<JournalPage>('journal'),
  drafts: new Shelf<Draft>('drafts'),
  quick: new Shelf<QuickNote>('quick'),
  todos: new Shelf<Todo>('todos'),
  affirmations: new Shelf<Affirmation>('affirmations'),
  voices: new Shelf<VoiceNote>('voices'),
  kv: new Shelf<Setting>('kv'),
};
export const shelf = (kind: Kind) =>
  book[kind] as unknown as {
    get: (id: string) => ({ id: string } & Record<string, unknown>) | undefined;
    bring: (id: string, row: unknown) => void;
  };
/** Changes that arrived from the account are all in: draw them. */
export const arrived = moved;
/** Someone signed out, or locked it: nothing stays behind in memory. */
export function closeBook() {
  for (const s of Object.values(book)) s.forget();
  sounds.clear();
  moved();
}
/** For tests. */
export function emptyBook() {
  for (const s of Object.values(book)) s.clear();
}

/** Run `ask` now, and again whenever anything in the journal changes. */
export function useLiveQuery<T>(ask: () => T | Promise<T>, deps: unknown[]): T | undefined;
export function useLiveQuery<T>(ask: () => T | Promise<T>, deps: unknown[], first: T): T;
export function useLiveQuery<T>(ask: () => T | Promise<T>, deps: unknown[], first?: T): T | undefined {
  const [answer, setAnswer] = useState<T | undefined>(first);
  const latest = useRef(ask);
  latest.current = ask;
  // before anything is painted, so what's already here never shows up a moment late
  useLayoutEffect(() => {
    let here = true;
    let turn = 0;
    const again = () => {
      const mine = (turn += 1);
      const got = latest.current();
      if (got instanceof Promise) void got.then((v) => here && mine === turn && setAnswer(v));
      else setAnswer(got);
    };
    again();
    watchers.add(again);
    return () => {
      here = false;
      watchers.delete(again);
    };
    // oxlint-disable-next-line react/exhaustive-deps
  }, deps);
  return answer;
}

// ------------------------------------------------------------------------------------------- recordings

const sounds = new Map<string, Blob>();
let fetchSound: (id: string) => Promise<Blob> = () => Promise.reject(new Error('not open'));
let keepSound: (id: string) => Promise<void> = () => Promise.resolve();
export function soundsFrom(get: typeof fetchSound, save: typeof keepSound) {
  fetchSound = get;
  keepSound = save;
}
/** One made here that the account doesn't have yet. */
export const soundOf = (id: string) => sounds.get(id);

export const voiceRepo = {
  /** Resolves once your account has it; throws (and forgets it) if it couldn't be saved. */
  async add(blob: Blob, secs: number): Promise<string> {
    const id = newId();
    sounds.set(id, blob);
    book.voices.add({ id, date: Date.now(), secs });
    try {
      await keepSound(id);
    } catch (e) {
      voiceRepo.remove(id);
      throw e;
    }
    return id;
  },
  get: (id: string) => book.voices.get(id),
  /** The sound itself, fetched the first time it's needed. Undefined when it isn't there (any more). */
  async sound(id: string): Promise<Blob | undefined> {
    const had = sounds.get(id);
    if (had) return had;
    if (!book.voices.get(id)) return undefined;
    try {
      const got = await fetchSound(id);
      sounds.set(id, got);
      return got;
    } catch {
      return undefined;
    }
  },
  remove(id: string) {
    sounds.delete(id);
    book.voices.delete(id);
  },
};

// ------------------------------------------------------------------------------------------- what's written

const newId = () => crypto.randomUUID();

/** Only today's pages and notes can change; earlier days are kept as they were written. */
export function isToday(ts: number, now: Date = new Date()): boolean {
  const d = new Date(ts);
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
}

export const journalRepo = {
  async add(text: string, ctx: JournalPage['ctx'] = null, look?: Look, voice?: VoiceRef) {
    const t = text.trim();
    if (!t && !voice) return;
    book.journal.add({
      id: newId(),
      date: Date.now(),
      text: t,
      ctx,
      ...(look ? { look } : {}),
      ...(voice ? { voice } : {}),
    });
  },
  /** change today's page (its words, or how it looks); an earlier day's page stays as it is */
  async edit(id: string, change: { text?: string; look?: Look }) {
    const p = book.journal.get(id);
    if (!p || !isToday(p.date)) return false;
    const text = change.text !== undefined ? change.text.trim() : p.text;
    if (!text && !p.voice) return false;
    return book.journal.update(id, { text, ...(change.look ? { look: change.look } : {}) });
  },
  async remove(id: string) {
    book.journal.delete(id);
  },
  /** newest first */
  recent: (limit = 20) => book.journal.toArray().reverse().slice(0, limit),
};

export const draftRepo = {
  async add(text: string, look?: Look, voice?: VoiceRef, left = false) {
    const t = text.trim();
    if (t || voice)
      book.drafts.add({
        id: newId(),
        date: Date.now(),
        text: t,
        ...(look ? { look } : {}),
        ...(voice ? { voice } : {}),
        ...(left ? { left } : {}),
      });
  },
  /** The page being written, kept as it's written: the same draft each time. Answers with its id. */
  keep(id: string | undefined, text: string, look?: Look, voice?: VoiceRef): string {
    const d = { date: Date.now(), text: text.trim(), look, voice };
    if (id && book.drafts.update(id, d)) return id;
    const fresh = newId();
    book.drafts.add({ id: fresh, left: true, date: d.date, text: d.text });
    book.drafts.update(fresh, d);
    return fresh;
  },
  /** Is there a page you walked away from since then? (Without taking it.) */
  hasLeft: (since: number): boolean => book.drafts.toArray().some((d) => d.left && d.date > since),
  /** The page you walked away from, if it was recent enough; it leaves the drafts as it goes back to you. */
  takeLeft(since: number): Draft | undefined {
    const d = draftRepo.list().find((x) => x.left);
    if (!d || d.date < since) return undefined;
    book.drafts.delete(d.id);
    return d;
  },
  remove: async (id: string) => book.drafts.delete(id),
  list: () => book.drafts.toArray().reverse(),
};

export const quickRepo = {
  async add(text: string) {
    const t = text.trim();
    if (t) book.quick.add({ id: newId(), date: Date.now(), text: t });
  },
  /** change today's note; an earlier day's note stays as it is */
  async edit(id: string, text: string) {
    const n = book.quick.get(id);
    const t = text.trim();
    if (!n || !t || !isToday(n.date)) return false;
    return book.quick.update(id, { text: t });
  },
  remove: async (id: string) => book.quick.delete(id),
  /** pinned first (newest pin first), then newest first */
  list: () =>
    book.quick
      .toArray()
      .reverse()
      .sort((a, b) => (b.pinned ?? 0) - (a.pinned ?? 0)),
  pin: async (id: string, on: boolean) => book.quick.update(id, { pinned: on ? Date.now() : undefined }),
};

export const todoRepo = {
  async add(text: string, rem: Reminder = null) {
    const t = text.trim();
    if (t) book.todos.add({ id: newId(), date: Date.now(), text: t, done: false, rem });
  },
  async toggle(id: string) {
    const t = book.todos.get(id);
    if (t) book.todos.update(id, { done: !t.done });
  },
  remove: async (id: string) => book.todos.delete(id),
  async setReminder(id: string, rem: Reminder) {
    book.todos.update(id, { rem, firedKey: undefined });
  },
  async markFired(id: string, key: string) {
    book.todos.update(id, { firedKey: key });
  },
  /** Oldest first, so a list reads top to bottom in the order it was written. */
  list: () => book.todos.toArray(),
};

/** Which note to self is pinned to Home. */
export const SHOWN = 'shown';

export const affirmRepo = {
  list: () => book.affirmations.toArray(),
  shownId: () => book.kv.get(SHOWN)?.value as string | undefined,
  /** Pin one of yours to Home; null goes back to a new one from Niamind each day. */
  async setShown(id: string | null) {
    if (id === null) book.kv.delete(SHOWN);
    else book.kv.put({ id: SHOWN, date: Date.now(), value: id });
  },
  /** Your first one is pinned to Home straight away: you wrote it to see it. Returns its id. */
  async add(text: string): Promise<string | undefined> {
    const t = text.trim();
    if (!t) return undefined;
    const id = newId();
    const first = book.affirmations.count() === 0;
    book.affirmations.add({ id, date: Date.now(), text: t });
    if (first) await affirmRepo.setShown(id);
    return id;
  },
  /** Removing the pinned one goes back to Niamind's note of the day. */
  async remove(id: string): Promise<void> {
    await affirmRepo.setVoice(id, undefined);
    book.affirmations.delete(id);
    if (affirmRepo.shownId() === id) await affirmRepo.setShown(null);
  },
  async setVoice(id: string, voice: Blob | undefined, secs?: number) {
    const had = book.affirmations.get(id)?.voice;
    const made = voice ? await voiceRepo.add(voice, Math.max(1, Math.round(secs ?? 1))) : undefined;
    book.affirmations.update(id, { voice: made, voiceSecs: voice ? secs : undefined });
    if (had) voiceRepo.remove(had);
  },
};

/** The note to self you pinned to Home, if any (otherwise Home shows Niamind's note of the day). */
export function pickShown(list: Affirmation[], shownId: string | undefined): Affirmation | undefined {
  return list.find((a) => a.id === shownId);
}
