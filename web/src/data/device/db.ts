import Dexie, { type Table } from 'dexie';
import type { Look } from '@/features/journal/look';
import type { VoiceRef } from '@/data/api/types';

/**
 * Everything in this file stays on the person's phone or computer. Nothing here sends it anywhere: if they choose
 * to keep a copy in their account, data/journal/sync.ts locks each thing first, so the server can't read it.
 */

/** A voice note, as handed around the app: where it lives and how long it is. `device:<id>` lives in this browser only. */
export type { VoiceRef };
export type VoiceNote = { id: string; date: number; blob: Blob; secs: number };
export type JournalPage = { id: string; date: number; text: string; ctx: { roomId: string; title: string } | null; shared?: boolean; look?: Look; voice?: VoiceRef };
/** `left`: saved because you walked away mid-page (not with Save draft): Home picks it up where you left off. */
export type Draft = { id: string; date: number; text: string; look?: Look; voice?: VoiceRef; left?: boolean };
/** `pinned`: when it was pinned; pinned notes come first */
export type QuickNote = { id: string; date: number; text: string; pinned?: number };
/** once: on `date` (YYYY-MM-DD, local) at `time` (HH:MM). daily: every day at `time`. */
export type Reminder = { kind: 'once' | 'daily'; date: string; time: string } | null;
export type Todo = { id: string; date: number; text: string; done: boolean; rem: Reminder; firedKey?: string };
export type Picture = { id: string; date: number; blob: Blob; w: number; h: number };
export type Affirmation = { id: string; date: number; text: string; voice?: Blob; voiceSecs?: number };
type Kv = { key: string; value: unknown };
/** What the copy in their account already has: which thing, a fingerprint of it as last copied, and its number there. */
export type Copied = { id: string; t: string; print: string; seq: number };

/** The one journal every account on a device used to share. It keeps its name for the account it belongs to. */
export const LEGACY = 'niamind';

export class NiamindDB extends Dexie {
  journal!: Table<JournalPage, string>;
  drafts!: Table<Draft, string>;
  quick!: Table<QuickNote, string>;
  todos!: Table<Todo, string>;
  album!: Table<Picture, string>;
  affirmations!: Table<Affirmation, string>;
  kv!: Table<Kv, string>;
  voices!: Table<VoiceNote, string>;
  copied!: Table<Copied, string>;
  constructor(name: string) {
    super(name);
    this.version(1).stores({ journal: 'id, date' });
    this.version(2).stores({
      journal: 'id, date',
      drafts: 'id, date',
      quick: 'id, date',
      todos: 'id, date',
      album: 'id, date',
      affirmations: 'id, date',
      kv: 'key',
    });
    this.version(3).stores({ voices: 'id, date' });
    this.version(4).stores({ copied: 'id' });
  }
}

/**
 * The journal of whoever is signed in. Each account on this device has its own (see whose.ts, which opens the
 * right one before anything draws). It's set once per page load: a different account means a fresh page, so
 * nothing half-written or half-copied can cross from one person to another.
 */
export let deviceDb = new NiamindDB(LEGACY);
export function openJournalNamed(name: string): void {
  if (name !== deviceDb.name) deviceDb = new NiamindDB(name);
}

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
    await deviceDb.journal.add({ id: newId(), date: Date.now(), text: t, ctx, ...(look ? { look } : {}), ...(voice ? { voice } : {}) });
  },
  /** change today's page (its words, or how it looks); an earlier day's page stays as it is */
  async edit(id: string, change: { text?: string; look?: Look }) {
    const p = await deviceDb.journal.get(id);
    if (!p || !isToday(p.date)) return false;
    const text = change.text !== undefined ? change.text.trim() : p.text;
    if (!text && !p.voice) return false;
    await deviceDb.journal.update(id, { text, ...(change.look ? { look: change.look } : {}) });
    return true;
  },
  async remove(id: string) {
    await deviceDb.journal.delete(id);
  },
  recent(limit = 20) {
    return deviceDb.journal.orderBy('date').reverse().limit(limit).toArray();
  },
};

export const draftRepo = {
  async add(text: string, look?: Look, voice?: VoiceRef, left = false) {
    const t = text.trim();
    if (t || voice) await deviceDb.drafts.add({ id: newId(), date: Date.now(), text: t, ...(look ? { look } : {}), ...(voice ? { voice } : {}), ...(left ? { left } : {}) });
  },
  /** Is there a page you walked away from since then? (Without taking it.) */
  async hasLeft(since: number): Promise<boolean> {
    return (await deviceDb.drafts.where('date').above(since).toArray()).some((d) => d.left);
  },
  /** The page you walked away from, if it was recent enough; it leaves the drafts as it goes back to you. */
  async takeLeft(since: number): Promise<Draft | undefined> {
    return deviceDb.transaction('rw', deviceDb.drafts, async () => {
      const d = (await deviceDb.drafts.orderBy('date').reverse().toArray()).find((x) => x.left);
      if (!d || d.date < since) return undefined;
      await deviceDb.drafts.delete(d.id);
      return d;
    });
  },
  remove: (id: string) => deviceDb.drafts.delete(id),
  list: () => deviceDb.drafts.orderBy('date').reverse().toArray(),
};

export const quickRepo = {
  async add(text: string) {
    const t = text.trim();
    if (t) await deviceDb.quick.add({ id: newId(), date: Date.now(), text: t });
  },
  /** change today's note; an earlier day's note stays as it is */
  async edit(id: string, text: string) {
    const n = await deviceDb.quick.get(id);
    const t = text.trim();
    if (!n || !t || !isToday(n.date)) return false;
    await deviceDb.quick.update(id, { text: t });
    return true;
  },
  remove: (id: string) => deviceDb.quick.delete(id),
  /** pinned first (newest pin first), then newest first */
  list: async () => (await deviceDb.quick.orderBy('date').reverse().toArray()).sort((a, b) => (b.pinned ?? 0) - (a.pinned ?? 0)),
  pin: (id: string, on: boolean) => deviceDb.quick.update(id, { pinned: on ? Date.now() : undefined }),
};

export const todoRepo = {
  async add(text: string, rem: Reminder = null) {
    const t = text.trim();
    if (t) await deviceDb.todos.add({ id: newId(), date: Date.now(), text: t, done: false, rem });
  },
  async toggle(id: string) {
    await deviceDb.todos.where('id').equals(id).modify((t) => {
      t.done = !t.done;
    });
  },
  remove: (id: string) => deviceDb.todos.delete(id),
  async setReminder(id: string, rem: Reminder) {
    await deviceDb.todos.update(id, { rem, firedKey: undefined });
  },
  async markFired(id: string, key: string) {
    await deviceDb.todos.update(id, { firedKey: key });
  },
  /** Oldest first, so a list reads top to bottom in the order it was written. */
  list: () => deviceDb.todos.orderBy('date').toArray(),
};

export const albumRepo = {
  async add(blob: Blob, w: number, h: number) {
    await deviceDb.album.add({ id: newId(), date: Date.now(), blob, w, h });
  },
  remove: (id: string) => deviceDb.album.delete(id),
  list: () => deviceDb.album.orderBy('date').reverse().toArray(),
};

// The three starters older versions put in everyone's list. Niamind's own notes rotate daily now (see
// features/journal/houseNotes.ts), so these go, unless someone recorded their voice on one.
const OLD_STARTERS = ['Small start, still a start.', 'Phone in the other room tonight.', 'Say yes to the walk.'];
const SHOWN = 'affirmation.shown';
const TIDIED = 'affirmation.starters-tidied';

export const affirmRepo = {
  /** Once per device: take out the old starter notes nobody made their own. Safe to call many times. */
  async tidyStarters() {
    await deviceDb.transaction('rw', deviceDb.affirmations, deviceDb.kv, async () => {
      if (await deviceDb.kv.get(TIDIED)) return;
      const shown = (await deviceDb.kv.get(SHOWN))?.value;
      const old = (await deviceDb.affirmations.toArray()).filter((a) => OLD_STARTERS.includes(a.text) && !a.voice);
      await deviceDb.affirmations.bulkDelete(old.map((a) => a.id));
      if (old.some((a) => a.id === shown)) await deviceDb.kv.delete(SHOWN);
      await deviceDb.kv.put({ key: TIDIED, value: true });
    });
  },
  list: () => deviceDb.affirmations.orderBy('date').toArray(),
  async shownId(): Promise<string | undefined> {
    return (await deviceDb.kv.get(SHOWN))?.value as string | undefined;
  },
  /** Pin one of yours to Home; null goes back to a new one from Niamind each day. */
  async setShown(id: string | null) {
    if (id === null) await deviceDb.kv.delete(SHOWN);
    else await deviceDb.kv.put({ key: SHOWN, value: id });
  },
  /** Your first one is pinned to Home straight away: you wrote it to see it. Returns its id. */
  async add(text: string): Promise<string | undefined> {
    const t = text.trim();
    if (!t) return undefined;
    const id = newId();
    await deviceDb.transaction('rw', deviceDb.affirmations, deviceDb.kv, async () => {
      const first = (await deviceDb.affirmations.count()) === 0;
      await deviceDb.affirmations.add({ id, date: Date.now(), text: t });
      if (first) await deviceDb.kv.put({ key: SHOWN, value: id });
    });
    return id;
  },
  /** Removing the pinned one goes back to Niamind's note of the day. */
  async remove(id: string): Promise<void> {
    await deviceDb.transaction('rw', deviceDb.affirmations, deviceDb.kv, async () => {
      await deviceDb.affirmations.delete(id);
      if ((await deviceDb.kv.get(SHOWN))?.value === id) await deviceDb.kv.delete(SHOWN);
    });
  },
  async setVoice(id: string, voice: Blob | undefined, secs?: number) {
    await deviceDb.affirmations.update(id, { voice, voiceSecs: voice ? secs : undefined });
  },
};

/** The note to self you pinned to Home, if any (otherwise Home shows Niamind's note of the day). */
export function pickShown(list: Affirmation[], shownId: string | undefined): Affirmation | undefined {
  return list.find((a) => a.id === shownId);
}

const KEPT = 'kept.posts';

/** "Keep" on someone's post: a snippet goes into your notes, and the post remembers it was kept. Device only. */
export const keptRepo = {
  async ids(): Promise<string[]> {
    return ((await deviceDb.kv.get(KEPT))?.value as string[] | undefined) ?? [];
  },
  async clear() {
    await deviceDb.kv.delete(KEPT);
  },
  async keep(postId: string, snippet: string) {
    await deviceDb.transaction('rw', deviceDb.kv, deviceDb.quick, async () => {
      const ids = ((await deviceDb.kv.get(KEPT))?.value as string[] | undefined) ?? [];
      if (ids.includes(postId)) return;
      await deviceDb.kv.put({ key: KEPT, value: [...ids, postId] });
      await deviceDb.quick.add({ id: newId(), date: Date.now(), text: snippet });
    });
  },
};

/** Voice notes recorded here. They never leave the device until an upload transport is switched on. */
export const voiceRepo = {
  async add(blob: Blob, secs: number): Promise<string> {
    const id = newId();
    await deviceDb.voices.add({ id, date: Date.now(), blob, secs });
    return id;
  },
  get: (id: string) => deviceDb.voices.get(id),
  remove: (id: string) => deviceDb.voices.delete(id),
};
