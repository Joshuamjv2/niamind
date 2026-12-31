import { Blob as NodeBlob } from 'node:buffer';
import { waitFor } from '@testing-library/react';
import { journalApi, mockJournal } from '@/data/api/journal';
import { ApiError } from '@/data/http/errors';
import { LEGACY, ownName, PhoneJournal } from '@/data/device/db';
import { oldPages, resetWhose } from '@/data/device/whose';
import { affirmRepo, book, journalRepo, voiceRepo } from './book';
import { flush, keepJournal, lockNow, openLock, putLock, refresh, takeLockOff, timing, useJournal } from './keeper';
import { moveOld, moveOldCopy } from './moving';

let stop = () => {};
const arrive = async (who = 'u1') => {
  stop = keepJournal(who);
  await waitFor(() => expect(useJournal.getState().status).not.toBe('loading'));
};
const leave = () => {
  stop();
  stop = () => {};
};
const there = () =>
  [...mockJournal.entries.values()]
    .filter((e) => e.kind === 'journal' && e.row)
    .map((e) => e.row!.text)
    .sort();
const here = () =>
  book.journal
    .toArray()
    .map((p) => p.text)
    .sort();

beforeEach(() => (timing.saveMs = 5));
afterEach(async () => {
  leave();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  for (const n of [LEGACY, ownName('u1')]) await new PhoneJournal(n).delete();
  await resetWhose();
});

it('saves by itself, comes back on another device, and leaves nothing behind', async () => {
  await arrive();
  await journalRepo.add('one');
  await journalRepo.add('two');
  await waitFor(() => expect(there()).toEqual(['one', 'two']));
  await journalRepo.remove(book.journal.toArray()[0]!.id);
  await waitFor(() => expect(there()).toHaveLength(1));
  leave();
  expect(here()).toEqual([]);
  await arrive();
  expect(here()).toEqual(there());
});

it('brings what another device wrote, and keeps what changed here', async () => {
  await arrive();
  await journalApi.save([{ id: 'x', kind: 'journal', row: { id: 'x', date: 1, text: 'from my laptop' } }]);
  await refresh();
  expect(here()).toEqual(['from my laptop']);
});

it('offline: nothing is lost, even when the page closes first', async () => {
  await arrive();
  mockJournal.offline = true;
  await journalRepo.add('on the bus');
  await flush();
  leave();
  mockJournal.offline = false;
  await arrive('someone-else');
  expect([here(), there()]).toEqual([[], []]); // hers waits for her
  leave();
  await arrive();
  expect(here()).toEqual(['on the bus']);
  await waitFor(() => expect(there()).toEqual(['on the bus']));
  expect(Object.keys(localStorage).filter((k) => k.startsWith('niamind.unsaved'))).toEqual([]);
});

it('opening offline: you can still write, and it all comes together later', async () => {
  await journalApi.save([{ id: 'x', kind: 'journal', row: { id: 'x', date: 1, text: 'before' } }]);
  mockJournal.offline = true;
  await arrive();
  expect(useJournal.getState().status).toBe('offline');
  await journalRepo.add('meanwhile');
  mockJournal.offline = false;
  await refresh();
  expect(here()).toEqual(['before', 'meanwhile']);
  await waitFor(() => expect(there()).toEqual(['before', 'meanwhile']));
});

it('one page it will not take does not hold up the rest', async () => {
  await arrive();
  const save = journalApi.save.bind(journalApi);
  vi.spyOn(journalApi, 'save').mockImplementation(async (entries, keep) => {
    if (entries.some((e) => e.row?.text === 'huge')) throw new ApiError(413, 'too_big', '');
    return save(entries, keep);
  });
  await journalRepo.add('huge');
  await journalRepo.add('fine');
  await waitFor(() => expect(there()).toEqual(['fine']));
  expect(here()).toEqual(['fine', 'huge']);
});

it('a recording is only "kept" once it is saved, and plays on another device', async () => {
  await arrive();
  const id = await voiceRepo.add(new Blob(['la la']), 3);
  leave();
  await arrive();
  expect(await (await voiceRepo.sound(id))!.text()).toBe('la la');
  mockJournal.offline = true;
  await expect(voiceRepo.add(new Blob(['x']), 3)).rejects.toThrow();
  expect(book.voices.count()).toBe(1);
});

it('locked: nothing is here, until it is opened', async () => {
  await arrive();
  await journalRepo.add('secret');
  await putLock('teas');
  expect(useJournal.getState()).toMatchObject({ status: 'ready', lock: true });
  await journalRepo.add('last words'); // not saved yet when it closes
  await lockNow();
  expect([useJournal.getState().status, here()]).toEqual(['locked', []]);
  expect(there()).toEqual(['last words', 'secret']);
  await expect(openLock('tea?')).rejects.toMatchObject({ code: 'wrong_word' });
  const seen: string[] = [];
  const stop = useJournal.subscribe((j) => seen.push(j.status));
  await openLock('teas');
  stop();
  // from the lock straight to the pages: never an empty journal in between
  expect([...new Set(seen)]).toEqual(['locked', 'ready']);
  expect(here()).toEqual(['last words', 'secret']);
  leave();
  await arrive(); // a reload closes it
  expect([useJournal.getState().status, here()]).toEqual(['locked', []]);
  await openLock('teas');
  await takeLockOff();
  leave();
  await arrive();
  expect(useJournal.getState()).toMatchObject({ status: 'ready', lock: false });
});

it('closes by itself after a few minutes away', async () => {
  await arrive();
  await putLock('teas');
  const eyes = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  timing.awayMs = 20;
  document.dispatchEvent(new Event('visibilitychange'));
  await waitFor(() => expect(useJournal.getState().status).toBe('locked'));
  timing.awayMs = 300_000;
  eyes.mockRestore();
});

it('moves an old journal: pages, recordings, the pinned note; never over anything newer', async () => {
  vi.stubGlobal('Blob', NodeBlob); // jsdom's own can't be kept in a browser database
  const old = new PhoneJournal(ownName('u1'));
  const date = Date.now() - 1000;
  await old.journal.bulkAdd([
    { id: 'p1', date, text: 'old', ctx: null, voice: { ref: 'device:v1', secs: 4 } },
    { id: 'p2', date, text: 'older version', ctx: null },
  ]);
  await old.voices.add({ id: 'v1', date, secs: 4, blob: new Blob(['sound']) });
  await old.affirmations.bulkAdd([
    { id: 'n1', date, text: 'Breathe', voice: new Blob(['breathe']), voiceSecs: 2.4 },
    { id: 's1', date, text: 'Say yes to the walk.' },
  ]);
  await old.kv.put({ key: 'affirmation.shown', value: 'n1' });
  await old.album.add({ id: 'a1', date, blob: new Blob(['pic']), w: 1, h: 1 });
  await journalApi.save([{ id: 'p2', kind: 'journal', row: { id: 'p2', date, text: 'newer' } }]);
  await arrive();
  await moveOld('u1', (await oldPages('u1'))!);
  expect(here()).toEqual(['newer', 'old']);
  expect(affirmRepo.list()).toEqual([{ id: 'n1', date, text: 'Breathe', voice: 'n1-v', voiceSecs: 2.4 }]);
  expect(affirmRepo.shownId()).toBe('n1');
  expect(await (await voiceRepo.sound('v1'))!.text()).toBe('sound');
  expect(await oldPages('u1')).toBeNull();
  expect(await old.album.count()).toBe(1); // pictures go to the album, when asked
});

it('a move that fails half way leaves everything on the phone', async () => {
  const old = new PhoneJournal(ownName('u1'));
  await old.journal.add({ id: 'p1', date: 1, text: 'old', ctx: null });
  await arrive();
  mockJournal.offline = true;
  await expect(moveOld('u1', (await oldPages('u1'))!)).rejects.toThrow();
  expect(await old.journal.count()).toBe(1);
});

it('opens a copy that was locked with the old code, once, and then it is gone', async () => {
  const enc = new TextEncoder();
  const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
  const seal = async (key: Uint8Array<ArrayBuffer>, data: Uint8Array<ArrayBuffer>, about: string) => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const k = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
    const out = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(about) }, k, data);
    return new Uint8Array([...iv, ...new Uint8Array(out)]);
  };
  const key = crypto.getRandomValues(new Uint8Array(32));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const base = await crypto.subtle.importKey('raw', enc.encode('five easy words go here'), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const how = { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 1000 };
  const stretched = new Uint8Array(await crypto.subtle.deriveBits(how, base, 256));
  const head = enc.encode(JSON.stringify({ t: 'journal', row: { id: 'p1', date: 1, text: 'from the copy' } }));
  const packed = new Uint8Array([0, 0, 0, head.length, ...head]);
  mockJournal.old = {
    copy: {
      id: 'c1',
      items: 1,
      salt: b64(salt),
      rounds: 1000,
      wrapped: b64(await seal(stretched, key, 'key')),
      spare: null,
    },
    items: new Map([['p1', { data: b64(await seal(key, packed, 'c1:p1')) }]]),
  };
  await arrive();
  expect(await moveOldCopy('u1', 'not it')).toBe(false);
  expect(await moveOldCopy('u1', 'Five easy words, go here')).toBe(true);
  expect(here()).toEqual(['from the copy']);
  expect([mockJournal.old, useJournal.getState().oldCopy]).toEqual([null, null]);
});
