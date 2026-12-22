import { Blob as RealBlob } from 'node:buffer';
import { deviceDb, journalRepo, quickRepo, todoRepo } from '@/data/device/db';
import { mockJournal } from '@/data/api/journal';
import { lockKey, newCode, newKey, openKey, pack, readCode, seal, tidyCode, unpack, unseal } from './lock';
import { changeCode, openCopy, resetJournalCopy, seeCode, startCopy, stopCopy, syncJournal, useJournalCopy } from './sync';
import { WORDS } from './words';

const CODE = 'river lamp mango quiet stone';
const wipe = async () => {
  await resetJournalCopy();
  await Promise.all(deviceDb.tables.map((t) => t.clear()));
};
// the test browser's own Blob comes back empty from storage; Node's behaves like a real one
beforeAll(() => void vi.stubGlobal('Blob', RealBlob));
afterAll(() => void vi.unstubAllGlobals());
beforeEach(wipe);

/** Another phone: everything on this one set aside, then brought back. */
async function onAnotherPhone(fn: () => Promise<void>) {
  await resetJournalCopy();
  const kept = await Promise.all(deviceDb.tables.map(async (t) => [t, await t.toArray()] as const));
  await Promise.all(deviceDb.tables.map((t) => t.clear()));
  await fn();
  const theirs = await Promise.all(deviceDb.tables.map(async (t) => [t, await t.toArray()] as const));
  await wipe();
  for (const [t, rows] of kept) await t.bulkPut(rows);
  return async (again: () => Promise<void>) => {
    await resetJournalCopy();
    const mine = await Promise.all(deviceDb.tables.map(async (t) => [t, await t.toArray()] as const));
    await wipe();
    for (const [t, rows] of theirs) await t.bulkPut(rows);
    await again();
    await wipe();
    for (const [t, rows] of mine) await t.bulkPut(rows);
  };
}
const open = async () => {
  expect(await openCopy('u1', CODE)).toBe(true);
  await syncJournal('u1');
};
const texts = async () => (await deviceDb.journal.toArray()).map((p) => p.text).sort();

describe('the lock', () => {
  it('opens with the code, however it was typed, and with nothing else', async () => {
    const key = newKey();
    const lock = await lockKey(key, CODE);
    expect(await openKey(lock, '  River, LAMP-mango  quiet stone ')).toEqual(key);
    expect(await openKey(lock, 'river lamp mango quiet stove')).toBeNull();
    expect(await readCode(key, lock)).toBe(CODE);
    expect(JSON.stringify(lock)).not.toContain('river');
  });

  it('notices a changed byte, and an item put in another’s place', async () => {
    const key = newKey();
    const locked = await seal(key, pack({ t: 'journal', row: { id: 'a' } }, new Uint8Array([1, 2, 3])), 'c:a');
    const { inside, blob } = unpack(await unseal(key, locked, 'c:a'));
    expect(inside.row.id).toBe('a');
    expect([...blob]).toEqual([1, 2, 3]);
    await expect(unseal(key, locked, 'c:b')).rejects.toBeTruthy();
    locked[20]! ^= 1;
    await expect(unseal(key, locked, 'c:a')).rejects.toBeTruthy();
  });

  it('gives five different everyday words each time', () => {
    const a = newCode();
    expect(a.split(' ')).toHaveLength(5);
    expect(a.split(' ').every((w) => WORDS.includes(w))).toBe(true);
    expect(tidyCode(a)).toBe(a);
    expect(new Set(Array.from({ length: 20 }, newCode)).size).toBe(20);
  });
});

describe('keeping a copy', () => {
  it('sends everything locked, and a new phone opens all of it', async () => {
    await journalRepo.add('A secret page');
    await quickRepo.add('A quick note');
    await todoRepo.add('Call mum');
    await deviceDb.voices.add({ id: 'v1', date: 1, blob: new Blob(['sound'], { type: 'audio/webm' }), secs: 3 });
    await deviceDb.kv.put({ key: 'affirmation.shown', value: 'x1' });
    await startCopy('u1', CODE);
    expect(useJournalCopy.getState()).toMatchObject({ status: 'on', problem: null, progress: null });
    expect(mockJournal.held!.items.size).toBe(5);
    const sent = JSON.stringify([mockJournal.held!.copy, ...mockJournal.held!.items.values()]);
    for (const secret of ['secret', 'river', 'mum', 'sound']) {
      expect(sent).not.toContain(secret);
      expect(sent).not.toContain(btoa(secret).slice(0, 6));
    }

    await onAnotherPhone(async () => {
      await syncJournal('u1');
      expect(useJournalCopy.getState().status).toBe('locked');
      expect(await openCopy('u1', 'wrong words entirely here')).toBe(false);
      expect(await deviceDb.journal.count()).toBe(0);
      await open();
      expect(await texts()).toEqual(['A secret page']);
      expect((await deviceDb.quick.toArray())[0]!.text).toBe('A quick note');
      expect((await deviceDb.kv.get('affirmation.shown'))!.value).toBe('x1');
      const v = (await deviceDb.voices.get('v1'))!;
      expect([v.secs, v.blob.type, await new Response(v.blob).text()]).toEqual([3, 'audio/webm', 'sound']);
      expect(await seeCode('u1')).toBe(CODE);
      expect(await seeCode('someone-else')).toBeNull();
    });
  });

  it('carries new, changed and removed things both ways, and never loses one side', async () => {
    await journalRepo.add('one');
    await journalRepo.add('two');
    await startCopy('u1', CODE);
    const [one, two] = (await deviceDb.journal.toArray()).sort((a, b) => (a.text < b.text ? -1 : 1));
    const other = await onAnotherPhone(async () => {
      await open();
      await journalRepo.add('three, from the other phone');
      await journalRepo.remove(one!.id);
      await journalRepo.edit(two!.id, { text: 'two, theirs' });
      await syncJournal('u1');
    });
    await journalRepo.edit(two!.id, { text: 'two, mine' }); // changed on both: this one stays, and goes up
    await syncJournal('u1');
    expect(await texts()).toEqual(['three, from the other phone', 'two, mine']);
    await other(async () => {
      await syncJournal('u1');
      expect(await texts()).toEqual(['three, from the other phone', 'two, mine']);
    });
    const { seq } = mockJournal.held!.copy;
    await syncJournal('u1');
    expect(mockJournal.held!.copy.seq).toBe(seq); // nothing changed, nothing sent
  });

  it('adds what was already written on the phone that opens it', async () => {
    await journalRepo.add('from Safari');
    await startCopy('u1', CODE);
    await onAnotherPhone(async () => {
      await journalRepo.add('already here');
      await open();
      expect(await texts()).toEqual(['already here', 'from Safari']);
    });
    await syncJournal('u1');
    expect(await texts()).toEqual(['already here', 'from Safari']);
  });

  it('pauses with no connection and carries on after', async () => {
    await journalRepo.add('one');
    await startCopy('u1', CODE);
    mockJournal.offline = true;
    await journalRepo.add('two');
    await syncJournal('u1');
    expect(useJournalCopy.getState()).toMatchObject({ status: 'on', problem: 'offline' });
    mockJournal.offline = false;
    await syncJournal('u1');
    expect(useJournalCopy.getState().problem).toBeNull();
    expect(mockJournal.held!.items.size).toBe(2);
  });

  it('an emptied browser never deletes the copy', async () => {
    await journalRepo.add('one');
    await startCopy('u1', CODE);
    await wipe();
    await syncJournal('u1');
    expect(useJournalCopy.getState().status).toBe('locked');
    expect([...mockJournal.held!.items.values()].every((i) => i.data)).toBe(true);
  });

  it('a new code works everywhere, the old one nowhere', async () => {
    await journalRepo.add('one');
    await startCopy('u1', CODE);
    const other = await onAnotherPhone(open);
    await changeCode('u1', 'my very own words');
    await other(async () => {
      await syncJournal('u1');
      expect(useJournalCopy.getState().status).toBe('on'); // still open there
      expect(await seeCode('u1')).toBe('my very own words');
    });
    await onAnotherPhone(async () => {
      expect(await openCopy('u1', CODE)).toBe(false);
      expect(await openCopy('u1', 'my very own words')).toBe(true);
      await syncJournal('u1');
    });
  });

  it('stopping deletes the copy and leaves every device its journal', async () => {
    await journalRepo.add('one');
    await startCopy('u1', CODE);
    const other = await onAnotherPhone(open);
    await stopCopy('u1');
    expect(mockJournal.held).toBeNull();
    expect(await texts()).toEqual(['one']);
    await other(async () => {
      await syncJournal('u1');
      expect(useJournalCopy.getState().status).toBe('off');
      expect(await texts()).toEqual(['one']);
    });
  });

  it('someone else signing in on this phone never sends this journal anywhere', async () => {
    await journalRepo.add('mine');
    await startCopy('u1', CODE);
    const { seq } = mockJournal.held!.copy;
    mockJournal.held = null; // the other person's account keeps nothing
    await deviceDb.journal.clear();
    await syncJournal('u2');
    expect(useJournalCopy.getState().status).toBe('off');
    expect(mockJournal.held).toBeNull();
    expect(await seeCode('u1')).toBe(CODE); // and the first person's is still set up
    expect(seq).toBe(1);
  });
});
