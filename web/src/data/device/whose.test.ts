import { LEGACY, ownName, PhoneJournal, withOld } from './db';
import { claim, notMine, oldPages, resetWhose } from './whose';

const DAY = 86_400_000;
const used = (...ids: string[]) => ids.forEach((id) => localStorage.setItem(`niamind.welcomed.${id}`, '1'));
async function pagesIn(name: string, ...texts: string[]) {
  const db = new PhoneJournal(name);
  await db.journal.bulkAdd(texts.map((text, i) => ({ id: text, date: Date.now() - (i + 1) * DAY, text, ctx: null })));
  db.close();
}

afterEach(async () => {
  for (const n of [LEGACY, ownName('amina'), ownName('sam')]) await new PhoneJournal(n).delete();
  await resetWhose();
  localStorage.clear();
});

it('nothing here: nothing asked, and nothing made', async () => {
  expect(await oldPages('amina', true)).toBeNull();
  expect((await indexedDB.databases()).map((d) => d.name)).not.toContain(LEGACY);
});

it('one account ever: it is theirs, and later people are never asked', async () => {
  used('amina');
  await pagesIn(LEGACY, 'hers');
  expect(await oldPages('amina')).toMatchObject({ name: LEGACY, sure: true, pages: 1 });
  used('sam');
  expect(await oldPages('sam')).toBeNull();
});

it('two shared it: each is asked, "no" is remembered, and "yes" makes it theirs', async () => {
  used('amina', 'sam');
  await pagesIn(LEGACY, 'one', 'two');
  expect(await oldPages('sam')).toMatchObject({ sure: false, pages: 2 });
  await notMine('sam');
  expect(await oldPages('sam')).toBeNull();
  await claim('amina');
  expect(await oldPages('amina')).toMatchObject({ sure: true, pages: 2 });
});

it('their own journal from the last version is found first', async () => {
  used('amina', 'sam');
  await pagesIn(LEGACY, 'shared');
  await pagesIn(ownName('sam'), 'his');
  expect(await oldPages('sam')).toMatchObject({ name: ownName('sam'), sure: true });
});

it('nobody known: someone already signed in has it, someone who just signed in is asked', async () => {
  await pagesIn(LEGACY, 'x');
  expect(await oldPages('amina', true)).toMatchObject({ sure: true });
  await resetWhose();
  expect(await oldPages('sam', false)).toMatchObject({ sure: false });
  expect(await oldPages('amina', false)).toBeNull();
});

it('starter notes from older versions do not count as writing', async () => {
  const db = new PhoneJournal(LEGACY);
  await db.affirmations.add({ id: 's', date: 1, text: 'Say yes to the walk.' });
  db.close();
  expect(await oldPages('amina', true)).toBeNull();
});

it('looking for a journal never harms one being written at that moment', async () => {
  for (let i = 0; i < 10; i++) {
    const name = ownName(`race${i}`);
    const looking = withOld(name, 0, (db) => db.journal.count());
    const db = new PhoneJournal(name);
    await db.journal.put({ id: 'p1', date: 1 });
    await looking;
    await new Promise((ok) => setTimeout(ok, 20));
    expect(await withOld(name, 0, (d) => d.journal.count())).toBe(1);
    db.close();
  }
});
