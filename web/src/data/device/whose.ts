import Dexie, { type Table } from 'dexie';
import { create } from 'zustand';
import { LEGACY, NiamindDB, openJournalNamed } from './db';

/**
 * Whose journal is on this device.
 *
 * Every account has its own. Before that, a device had one journal for whoever signed in, and it now belongs to:
 * - the account whose copy it holds the key to, or the only account that ever used Niamind here: no question asked;
 * - otherwise whoever says it's theirs. Someone else who also used this device before can say "that was mine":
 *   the old pages move to them, and anything written since stays with the account that wrote it.
 * Nobody who came to this device later is ever asked, so a new person can't claim someone's journal. Nothing is
 * deleted. This keeps accounts apart in the app; it is not a lock against someone who digs in the browser.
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

const TABLES = ['journal', 'drafts', 'quick', 'todos', 'album', 'affirmations', 'voices'] as const;
const COPY = 'journal.copy'; // the key to their locked copy (journal/sync.ts)
const SHOWN = 'affirmation.shown';
const own = (user: string) => `${LEGACY}:${user}`;

/** What the question shows: how much is in it and how recent, never what it says. */
export type Asked = { pages: number; other: number; last: number; taken: boolean };
type State = { user: string | null; asked: Asked | null };
/** `user`: whose journal is open now. `asked`: the question for whoever just signed in. */
export const useWhose = create<State>(() => ({ user: null, asked: null }));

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

async function look(db: NiamindDB, before: number): Promise<Omit<Asked, 'taken'>> {
  let pages = 0;
  let other = 0;
  let last = 0;
  for (const t of TABLES) {
    if (t === 'voices') continue; // they belong to a page
    await (db[t] as unknown as Table<{ id: string; date: number }>).each((r) => {
      if (r.date >= before) return;
      if (t === 'journal' || t === 'drafts') pages += 1;
      else other += 1;
      last = Math.max(last, r.date);
    });
  }
  return { pages, other, last };
}

const voiceOf = (row: Record<string, unknown>) => {
  const ref = (row.voice as { ref?: string } | undefined)?.ref;
  return ref?.startsWith('device:') ? ref.slice(7) : undefined;
};

/** Move things from one journal to another: copied first, taken out only once they're safely there. */
async function move(from: NiamindDB, to: NiamindDB, since: number): Promise<void> {
  const voices = new Set<string>();
  const took: [Table<Record<string, unknown>, string>, string[]][] = [];
  for (const t of TABLES) {
    const a = from[t] as unknown as Table<Record<string, unknown>, string>;
    const rows = (await a.toArray()).filter((r) => (r.date as number) >= since || (t === 'voices' && voices.has(r.id as string)));
    for (const r of rows) {
      const v = voiceOf(r); // a page takes its recording along
      if (v) voices.add(v);
    }
    await (to[t] as unknown as Table<Record<string, unknown>, string>).bulkPut(rows);
    took.push([a, rows.map((r) => r.id as string)]);
  }
  const shown = await from.kv.get(SHOWN);
  if (shown && (await to.affirmations.get(shown.value as string)) && !(await to.kv.get(SHOWN))) await to.kv.put(shown);
  for (const [a, ids] of took) await a.bulkDelete(ids);
}

const same = <T>(a: T[], b: T) => a.filter((x) => x !== b);

async function open(user: string, name: string) {
  openJournalNamed(name);
  useWhose.setState({ user, asked: null });
}

/**
 * Someone is signed in: open their journal, or ask whose the old one is. Safe to call again for the same person.
 * `resumed`: they were already signed in when the app opened, rather than just now.
 */
export async function openJournal(user: string, resumed = false): Promise<void> {
  const now = useWhose.getState().user;
  if (now === user) return;
  // someone else had theirs open in this page: start the page again, so nothing of it is left in memory
  if (now) return void page.reload();
  const db = new NiamindDB(LEGACY);
  try {
    let before = await read<string[]>('before');
    if (!before) await write('before', (before = usedHere()));
    let old = await read<Old>('old');
    if (!old) {
      const key = (await db.kv.get(COPY))?.value as { user?: string } | undefined;
      const has = await look(db, Infinity);
      const alone = before.length === 1 ? before[0]! : !before.length && resumed ? user : null;
      old = { user: key?.user ?? alone ?? (has.pages + has.other ? null : user), since: Date.now(), no: [] };
      await write('old', old);
    }
    if (old.user === user) return await open(user, LEGACY);
    // nobody known at all, and they only just signed in: they may be its owner, so ask (them only)
    if (!before.length) await write('before', (before = [user]));
    if (!old.no.includes(user) && before.includes(user)) {
      const has = await look(db, old.user ? old.since : Infinity);
      if (has.pages + has.other) return useWhose.setState({ asked: { ...has, taken: !!old.user } });
    }
    await open(user, own(user));
  } catch {
    // the browser won't keep anything (some private windows): the journal itself will say so
    const known = usedHere();
    await open(user, known.length > 1 || (known[0] && known[0] !== user) ? own(user) : LEGACY);
  } finally {
    db.close();
  }
}

/** The answer. "Yes" takes the old journal; "no" starts an empty one and leaves the old one waiting. */
export async function answerWhose(user: string, mine: boolean): Promise<void> {
  const old = (await read<Old>('old'))!;
  if (!mine) {
    await write('old', { ...old, no: [...same(old.no, user), user] });
    return open(user, own(user));
  }
  const db = new NiamindDB(LEGACY);
  if (old.user) {
    // what the other account wrote since it became theirs stays theirs
    const theirs = new NiamindDB(own(old.user));
    await move(db, theirs, old.since);
    // their link to a locked copy isn't this person's. If they keep one, they can open it again with the code
    await db.kv.delete(COPY);
    await db.copied.clear();
    theirs.close();
  }
  // anything this person wrote here in the meantime comes along
  const meantime = new NiamindDB(own(user));
  await move(meantime, db, 0);
  await write('old', { user, since: Date.now(), no: old.user ? same(same(old.no, user), old.user) : same(old.no, user) } satisfies Old);
  await meantime.delete();
  db.close();
  await open(user, LEGACY);
}

/** Swapped in tests: jsdom can't reload. */
export const page = { reload: () => window.location.reload() };

/** For tests: as if the page had just loaded, and (with `all`) as if this device never knew anyone. */
export async function resetWhose(all = true): Promise<void> {
  useWhose.setState({ user: null, asked: null });
  if (all) await who.facts.clear();
}
