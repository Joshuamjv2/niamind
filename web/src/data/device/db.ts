import Dexie, { type Table } from 'dexie';
import type { Look } from '@/features/journal/look';
import type { VoiceRef } from '@/data/api/types';

/**
 * Everything in this file stays on the person's phone or computer. It is never sent to the server.
 * (Backup to their own storage comes later; see "Your data and backup" in the design.)
 */

/** A voice note, as handed around the app: where it lives and how long it is. `device:<id>` lives in this browser only. */
export type { VoiceRef };
export type VoiceNote = { id: string; date: number; blob: Blob; secs: number };
export type JournalPage = { id: string; date: number; text: string; ctx: { roomId: string; title: string } | null; shared?: boolean; look?: Look; voice?: VoiceRef };
export type Draft = { id: string; date: number; text: string; look?: Look; voice?: VoiceRef };
export type QuickNote = { id: string; date: number; text: string };
/** once: on `date` (YYYY-MM-DD, local) at `time` (HH:MM). daily: every day at `time`. */
export type Reminder = { kind: 'once' | 'daily'; date: string; time: string } | null;
export type Todo = { id: string; date: number; text: string; done: boolean; rem: Reminder; firedKey?: string };
export type Picture = { id: string; date: number; blob: Blob; w: number; h: number };
export type Affirmation = { id: string; date: number; text: string; voice?: Blob; voiceSecs?: number };
type Kv = { key: string; value: unknown };

class NiamindDB extends Dexie {
  journal!: Table<JournalPage, string>;
  drafts!: Table<Draft, string>;
  quick!: Table<QuickNote, string>;
  todos!: Table<Todo, string>;
  album!: Table<Picture, string>;
  affirmations!: Table<Affirmation, string>;
  kv!: Table<Kv, string>;
  voices!: Table<VoiceNote, string>;
  constructor() {
    super('niamind');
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
  }
}

export const deviceDb = new NiamindDB();

const newId = () => crypto.randomUUID();

export const journalRepo = {
  async add(text: string, ctx: JournalPage['ctx'] = null, look?: Look, voice?: VoiceRef) {
    const t = text.trim();
    if (!t && !voice) return;
    await deviceDb.journal.add({ id: newId(), date: Date.now(), text: t, ctx, ...(look ? { look } : {}), ...(voice ? { voice } : {}) });
  },
  async remove(id: string) {
    await deviceDb.journal.delete(id);
  },
  recent(limit = 20) {
    return deviceDb.journal.orderBy('date').reverse().limit(limit).toArray();
  },
};

export const draftRepo = {
  async add(text: string, look?: Look, voice?: VoiceRef) {
    const t = text.trim();
    if (t || voice) await deviceDb.drafts.add({ id: newId(), date: Date.now(), text: t, ...(look ? { look } : {}), ...(voice ? { voice } : {}) });
  },
  remove: (id: string) => deviceDb.drafts.delete(id),
  list: () => deviceDb.drafts.orderBy('date').reverse().toArray(),
};

export const quickRepo = {
  async add(text: string) {
    const t = text.trim();
    if (t) await deviceDb.quick.add({ id: newId(), date: Date.now(), text: t });
  },
  remove: (id: string) => deviceDb.quick.delete(id),
  list: () => deviceDb.quick.orderBy('date').reverse().toArray(),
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

const SEED_AFFIRMATIONS = ['Small start, still a start.', 'Phone in the other room tonight.', 'Say yes to the walk.'];
const SHOWN = 'affirmation.shown';

export const affirmRepo = {
  /** First run: three gentle ones to start with. Safe to call many times. */
  async ensureSeed() {
    await deviceDb.transaction('rw', deviceDb.affirmations, deviceDb.kv, async () => {
      if ((await deviceDb.affirmations.count()) > 0) return;
      const now = Date.now();
      const rows = SEED_AFFIRMATIONS.map((text, i) => ({ id: newId(), date: now + i, text }));
      await deviceDb.affirmations.bulkAdd(rows);
      await deviceDb.kv.put({ key: SHOWN, value: rows[0]!.id });
    });
  },
  list: () => deviceDb.affirmations.orderBy('date').toArray(),
  async shownId(): Promise<string | undefined> {
    return (await deviceDb.kv.get(SHOWN))?.value as string | undefined;
  },
  async setShown(id: string) {
    await deviceDb.kv.put({ key: SHOWN, value: id });
  },
  async add(text: string) {
    const t = text.trim();
    if (t) await deviceDb.affirmations.add({ id: newId(), date: Date.now(), text: t });
  },
  /** Keeps at least one. Returns false when this was the last one. */
  async remove(id: string): Promise<boolean> {
    return deviceDb.transaction('rw', deviceDb.affirmations, deviceDb.kv, async () => {
      if ((await deviceDb.affirmations.count()) < 2) return false;
      await deviceDb.affirmations.delete(id);
      if ((await deviceDb.kv.get(SHOWN))?.value === id) {
        const first = await deviceDb.affirmations.orderBy('date').first();
        if (first) await deviceDb.kv.put({ key: SHOWN, value: first.id });
      }
      return true;
    });
  },
  async setVoice(id: string, voice: Blob | undefined, secs?: number) {
    await deviceDb.affirmations.update(id, { voice, voiceSecs: voice ? secs : undefined });
  },
};

/** The affirmation on Home: the one chosen, else the first. */
export function pickShown(list: Affirmation[], shownId: string | undefined): Affirmation | undefined {
  return list.find((a) => a.id === shownId) ?? list[0];
}

const KEPT = 'kept.posts';

/** "Keep" on someone's post: a snippet goes into your notes, and the post remembers it was kept. Device only. */
export const keptRepo = {
  async ids(): Promise<string[]> {
    return ((await deviceDb.kv.get(KEPT))?.value as string[] | undefined) ?? [];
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
