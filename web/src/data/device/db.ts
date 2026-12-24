import Dexie, { type Table } from 'dexie';

/**
 * Journals used to stay on the phone. This is only here to find what's still on one, so it can move to its owner's
 * account (data/journal/moving.ts). Nothing new is written here.
 */
type Row = Record<string, unknown> & { id: string; date: number };
export type Picture = { id: string; date: number; blob: Blob; w: number; h: number };
type Kv = { key: string; value: unknown };

/** The one journal every account on a device used to share. It kept its name for the account it belongs to. */
export const LEGACY = 'niamind';
export const ownName = (user: string) => `${LEGACY}:${user}`;

export class PhoneJournal extends Dexie {
  journal!: Table<Row, string>;
  drafts!: Table<Row, string>;
  quick!: Table<Row, string>;
  todos!: Table<Row, string>;
  album!: Table<Picture, string>;
  affirmations!: Table<Row, string>;
  kv!: Table<Kv, string>;
  voices!: Table<Row, string>;
  copied!: Table<{ id: string }, string>;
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
 * Is there one by that name? Dexie's own check makes an empty one and deletes it again, which can take a journal
 * being written at that moment with it; so read the browser's list, where it has one.
 */
async function isHere(name: string): Promise<boolean> {
  try {
    if (typeof indexedDB.databases === 'function') return (await indexedDB.databases()).some((d) => d.name === name);
    return await Dexie.exists(name);
  } catch {
    return false;
  }
}

/** Do something with an old journal, if this browser has one by that name (looking must not make an empty one). */
export async function withOld<T>(name: string, otherwise: T, fn: (db: PhoneJournal) => Promise<T>): Promise<T> {
  if (!(await isHere(name))) return otherwise;
  const db = new PhoneJournal(name);
  try {
    return await fn(db);
  } finally {
    db.close();
  }
}
