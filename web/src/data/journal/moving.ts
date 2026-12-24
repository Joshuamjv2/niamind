import type { Table } from 'dexie';
import { create } from 'zustand';
import { journalApi, type EntryIn } from '@/data/api/journal';
import { ownName, PhoneJournal, withOld, type Picture } from '@/data/device/db';
import { claim, namesOf, OLD_STARTERS, oldPages, type OldPages, type Place } from '@/data/device/whose';
import { isApiError } from '@/data/http/errors';
import { SHOWN, type Kind } from './book';
import { refresh, useJournal } from './keeper';
import { fromB64, openOld, unpack, unseal } from './oldCode';

/**
 * Moving a journal that's still on the phone into the account, when its owner says so. Each thing leaves the phone
 * only after the account has it, and nothing already in the account is ever overwritten.
 */

/** What's still on this phone for them, if anything. */
export const useOldPages = create<{ found: OldPages | null }>(() => ({ found: null }));
let latest = 0;
export async function lookForOldPages(user: string, resumed = false): Promise<OldPages | null> {
  const mine = ++latest;
  const found = await oldPages(user, resumed);
  if (mine !== latest) return null; // they left, or a newer look has begun: this answer is an old one
  useOldPages.setState({ found });
  return found;
}
/** They signed out: whatever a look still finds isn't for the next person. */
export function forgetOldPages() {
  latest += 1;
  useOldPages.setState({ found: null });
}

type Row = Record<string, unknown>;
type Sound = { id: string; blob: Blob; secs: number; date: number };
/** One old thing, as the account keeps it. */
type Ready = { entry?: EntryIn; sound?: Sound };

const secsOf = (n: unknown) => Math.min(600, Math.max(1, Math.round(Number(n) || 1)));
function ready(t: string, row: Row): Ready {
  const id = String(row.id);
  if (t === 'voices')
    return row.blob instanceof Blob
      ? { sound: { id, blob: row.blob, secs: secsOf(row.secs), date: Number(row.date) } }
      : {};
  if (t === 'affirmations') {
    const { voice, ...rest } = row;
    if (!(voice instanceof Blob)) return { entry: { id, kind: 'affirmations', row: rest } };
    const sound = { id: `${id}-v`, blob: voice, secs: secsOf(row.voiceSecs), date: Number(row.date) };
    return { entry: { id, kind: 'affirmations', row: { ...rest, voice: sound.id } }, sound };
  }
  return { entry: { id, kind: t as Kind, row } };
}
const shownRow = (value: unknown): EntryIn => ({ id: SHOWN, kind: 'kv', row: { id: SHOWN, date: Date.now(), value } });

/** False when it isn't a sound at all: that one can't be moved, and mustn't stop the rest. */
async function sendSound(s: Sound): Promise<boolean> {
  try {
    await journalApi.saveSound(s.id, s.blob, s.secs, s.date, true);
    return true;
  } catch (e) {
    if (isApiError(e) && (e.status === 415 || e.status === 413)) return false;
    throw e;
  }
}
async function sendAll(entries: EntryIn[]) {
  for (let i = 0; i < entries.length; i += 50) await journalApi.save(entries.slice(i, i + 50), true);
}

const COPY = 'journal.copy';
type Key = { copy: string; user: string; key: Uint8Array<ArrayBuffer> };

/** "Move it": everything from this place on the phone. Stops (and throws) if something doesn't arrive. */
export async function moveOld(user: string, from: Place): Promise<void> {
  if (from.name !== ownName(user)) await claim(user);
  await withOld(from.name, undefined, async (db) => {
    const all = [];
    for (const t of ['journal', 'drafts', 'quick', 'todos', 'affirmations'] as const)
      for (const row of await db[t].filter((r) => r.date < from.upTo).toArray())
        if (!(t === 'affirmations' && !row.voice && OLD_STARTERS.includes(row.text as string)))
          all.push({ t, row, r: ready(t, row) });
    // the recordings those pages have, then the pages
    for (const a of all) {
      const ref = (a.row.voice as { ref?: string } | undefined)?.ref;
      if (!ref?.startsWith('device:')) continue;
      const v = await db.voices.get(ref.slice(7));
      const s = v && ready('voices', v).sound;
      if (s && (await sendSound(s))) await db.voices.delete(s.id);
    }
    for (const a of all) if (a.r.sound && !(await sendSound(a.r.sound))) delete a.r.entry!.row!.voice;
    const entries = all.map((a) => a.r.entry!);
    const shown = (await db.kv.get('affirmation.shown'))?.value;
    if (shown && all.some((a) => a.row.id === shown)) entries.push(shownRow(shown));
    await sendAll(entries);
    for (const t of ['journal', 'drafts', 'quick', 'todos', 'affirmations'] as const)
      await (db[t] as unknown as Table<Row, string>).bulkDelete(
        all.filter((a) => a.t === t).map((a) => String(a.row.id)),
      );
  });
  await refresh();
  await lookForOldPages(user);
}

// ------------------------------------------------------------------ a copy that was locked with a code

/** The key to it, if this phone had it open. */
async function keyHere(user: string, copy: string): Promise<Key['key'] | null> {
  for (const name of await namesOf(user)) {
    const k = await withOld(name, undefined, async (db) => (await db.kv.get(COPY))?.value as Key | undefined);
    if (k?.user === user && k.copy === copy) return k.key;
  }
  return null;
}

/** Bring the old copy in. `secret`: their old code or password, when this phone doesn't have it open. False: wrong. */
export async function moveOldCopy(user: string, secret?: string): Promise<boolean> {
  const copy = useJournal.getState().oldCopy;
  if (!copy) return true;
  const key = secret ? await openOld(copy, secret) : await keyHere(user, copy.id);
  if (!key) return false;
  let seq = 0;
  for (;;) {
    const page = await journalApi.oldItems(copy.id, seq);
    const entries: EntryIn[] = [];
    for (const i of page.items) {
      seq = i.seq;
      if (i.gone) continue;
      const locked = i.data !== null ? fromB64(i.data) : await journalApi.oldData(copy.id, i.id);
      const { inside, blob } = unpack(await unseal(key, locked, `${copy.id}:${i.id}`));
      const row: Row = inside.blob
        ? { ...inside.row, [inside.blob.field]: new Blob([blob], { type: inside.blob.type }) }
        : inside.row;
      if (inside.t === 'kv') entries.push(shownRow(row.value));
      else if (inside.t === 'album') await keepPicture(user, row as unknown as Picture);
      else {
        const r = ready(inside.t, row);
        if (r.sound && !(await sendSound(r.sound)) && r.entry) delete r.entry.row!.voice;
        if (r.entry) entries.push(r.entry);
      }
    }
    await sendAll(entries);
    if (!page.more) break;
  }
  await journalApi.oldDone(copy.id);
  useJournal.setState({ oldCopy: null });
  await refresh();
  return true;
}
export async function deleteOldCopy(): Promise<void> {
  const copy = useJournal.getState().oldCopy;
  if (copy) await journalApi.oldDone(copy.id);
  useJournal.setState({ oldCopy: null });
}

// ------------------------------------------------------------------ old album pictures

/** The album has its own place (PhonePictures puts them there when asked): until then they wait on the phone. */
async function keepPicture(user: string, p: Picture) {
  const db = new PhoneJournal(ownName(user));
  try {
    await db.album.put(p);
  } finally {
    db.close();
  }
}
export async function phonePictures(user: string): Promise<Picture[]> {
  const all: Picture[] = [];
  for (const name of await namesOf(user)) all.push(...(await withOld(name, [], (db) => db.album.toArray())));
  return all.sort((a, b) => b.date - a.date);
}
export async function dropPicture(user: string, id: string) {
  for (const name of await namesOf(user)) await withOld(name, undefined, (db) => db.album.delete(id));
}

/** Posts "kept" on this phone, from before keeping moved to the account: their ids, once. */
export async function takeKept(user: string, done: (ids: string[]) => Promise<void>) {
  for (const name of await namesOf(user))
    await withOld(name, undefined, async (db) => {
      const ids = ((await db.kv.get('kept.posts'))?.value as string[] | undefined) ?? [];
      if (ids.length) await done(ids);
      await db.kv.delete('kept.posts');
    });
}
