import Dexie, { type Table } from 'dexie';
import { LEGACY, ownName, withOld, type PhoneJournal } from './db';

/**
 * Whose the pages still on this phone are.
 *
 * For a while every account had its own journal here; before that a phone had one for whoever signed in, and it
 * belongs to:
 * - the account whose locked copy it holds the key to, or the only account that ever used Niamind here: no question;
 * - otherwise whoever says it's theirs. Someone else who also used this phone before can say "that was mine", but
 *   only about what was written before it became someone's.
 * Nobody who came to this phone later is ever asked, so a new person can't claim someone's journal.
 */

type Old = { user: string | null; since: number; /** said it isn't theirs */ no: string[] };
class WhoDB extends Dexie {
  facts!: Table<{ key: string; value: unknown }, string>;
  constructor() {
    super('niamind-who');
    this.version(1).stores({ facts: 'key' });
  }
}
const who = new WhoDB();
const read = async <T>(key: string) => (await who.facts.get(key))?.value as T | undefined;
const write = (key: string, value: unknown) => who.facts.put({ key, value });

/** Where some old pages are: which journal, and up to when they count. */
export type Place = { name: string; upTo: number };
export type OldPages = Place & {
  /** we know they're theirs */ sure: boolean;
  pages: number;
  other: number;
  last: number;
};

/** The accounts that used Niamind here before journals were kept apart: they left small settings behind. */
function usedHere(): string[] {
  const ids = new Set<string>();
  try {
    for (const k of Object.keys(localStorage)) {
      const m = /^niamind\.(?:welcomed|signature|journal\.place|home\.folds)\.(.+)$/.exec(k);
      if (m && m[1] !== 'me') ids.add(m[1]!);
    }
  } catch {
    /* storage is off: nobody known */
  }
  return [...ids];
}

export const OLD_STARTERS = ['Small start, still a start.', 'Phone in the other room tonight.', 'Say yes to the walk.'];

async function look(db: PhoneJournal, upTo: number) {
  let pages = 0;
  let other = 0;
  let last = 0;
  for (const t of ['journal', 'drafts', 'quick', 'todos', 'affirmations'] as const)
    await db[t].each((r) => {
      if (r.date >= upTo) return;
      // three notes to self that older versions put in everyone's list
      if (t === 'affirmations' && !r.voice && OLD_STARTERS.includes(r.text as string)) return;
      if (t === 'journal' || t === 'drafts') pages += 1;
      else other += 1;
      last = Math.max(last, r.date);
    });
  return { pages, other, last };
}

/** Who has the shared one. Worked out once per phone. */
async function legacy(user: string, resumed: boolean): Promise<{ old: Old; before: string[] }> {
  let before = await read<string[]>('before');
  if (!before) await write('before', (before = usedHere()));
  let old = await read<Old>('old');
  if (!old) {
    const key = await withOld(
      LEGACY,
      undefined,
      async (db) => (await db.kv.get('journal.copy'))?.value as { user?: string } | undefined,
    );
    const alone = before.length === 1 ? before[0]! : !before.length && resumed ? user : null;
    old = { user: key?.user ?? alone, since: Date.now(), no: [] };
    await write('old', old);
  }
  // nobody known at all, and they only just signed in: they may be its owner, so ask (them only)
  if (!before.length) await write('before', (before = [user]));
  return { old, before };
}

/** The journals on this phone that are certainly theirs. */
export async function namesOf(user: string): Promise<string[]> {
  const old = await read<Old>('old').catch(() => undefined);
  return old?.user === user ? [LEGACY, ownName(user)] : [ownName(user)];
}

/**
 * Pages of theirs (or perhaps theirs) that are still on this phone, the next ones to ask about.
 * `resumed`: they were already signed in when the app opened, rather than just now.
 */
export async function oldPages(user: string, resumed = false): Promise<OldPages | null> {
  try {
    const nothing = { pages: 0, other: 0, last: 0 };
    const { old, before } = await legacy(user, resumed);
    for (const name of await namesOf(user)) {
      const has = await withOld(name, nothing, (db) => look(db, Infinity));
      if (has.pages + has.other) return { name, upTo: Infinity, sure: true, ...has };
    }
    if (old.user === user || old.no.includes(user) || !before.includes(user)) return null;
    const upTo = old.user ? old.since : Infinity;
    const has = await withOld(LEGACY, nothing, (db) => look(db, upTo));
    return has.pages + has.other ? { name: LEGACY, upTo, sure: false, ...has } : null;
  } catch {
    return null; // the browser keeps nothing (some private windows)
  }
}

/** "No, not mine": never asked about it again. */
export async function notMine(user: string): Promise<void> {
  const old = (await read<Old>('old'))!;
  await write('old', { ...old, no: [...old.no.filter((u) => u !== user), user] });
}
/** "Yes, mine", when nobody had it. */
export async function claim(user: string): Promise<void> {
  const old = (await read<Old>('old'))!;
  if (!old.user) await write('old', { ...old, user, since: Date.now() } satisfies Old);
}

/** For tests: as if this device never knew anyone. */
export const resetWhose = () => who.facts.clear();
