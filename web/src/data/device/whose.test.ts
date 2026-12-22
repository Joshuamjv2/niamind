import { answerWhose, openJournal, page, resetWhose, useWhose } from './whose';
import { LEGACY, NiamindDB, deviceDb, journalRepo } from './db';

const DAY = 86_400_000;
const used = (...ids: string[]) => ids.forEach((id) => localStorage.setItem(`niamind.welcomed.${id}`, '1'));
/** the shared journal, as older versions left it */
async function shared(...texts: string[]) {
  const db = new NiamindDB(LEGACY);
  await db.journal.bulkAdd(texts.map((text, i) => ({ id: text, date: Date.now() - (i + 1) * DAY, text, ctx: null })));
  db.close();
}
const pages = async () => (await deviceDb.journal.toArray()).map((p) => p.text).sort();
/** sign out, then someone else on a fresh page */
const next = async (user: string) => {
  await resetWhose(false);
  await openJournal(user);
};
const asked = () => useWhose.getState().asked;

afterEach(async () => {
  for (const n of [LEGACY, `${LEGACY}:amina`, `${LEGACY}:sam`, `${LEGACY}:zuri`]) await new NiamindDB(n).delete();
  localStorage.clear();
});

describe('whose journal is on this device', () => {
  it('one account ever: it simply becomes theirs, and later people get their own, unasked', async () => {
    used('amina');
    await shared('hers');
    await openJournal('amina');
    expect([asked(), await pages()]).toEqual([null, ['hers']]);
    used('sam'); // came later
    await next('sam');
    expect([asked(), await pages()]).toEqual([null, []]);
    await journalRepo.add('his');
    await next('amina');
    expect(await pages()).toEqual(['hers']);
    await next('sam');
    expect(await pages()).toEqual(['his']);
  });

  it('two accounts shared it: each is asked once; "no" leaves it for its owner', async () => {
    used('amina', 'sam');
    await shared('one', 'two');
    await openJournal('sam');
    expect(asked()).toMatchObject({ pages: 2, other: 0, taken: false });
    expect(useWhose.getState().user).toBeNull(); // nothing opens until they answer
    await answerWhose('sam', false);
    expect(await pages()).toEqual([]);
    await next('sam');
    expect(asked()).toBeNull();
    await next('amina');
    expect(asked()).toMatchObject({ pages: 2, taken: false });
    await answerWhose('amina', true);
    expect(await pages()).toEqual(['one', 'two']);
    await next('zuri');
    expect([asked(), await pages()]).toEqual([null, []]);
  });

  it('someone took it by mistake: the old pages go back, what they wrote since stays with them', async () => {
    used('amina', 'sam');
    await shared('hers');
    await openJournal('sam');
    await answerWhose('sam', true);
    await deviceDb.voices.add({ id: 'v1', date: Date.now() - 5 * DAY, blob: new Blob(['x']), secs: 3 });
    await deviceDb.journal.add({ id: 'his', date: Date.now() + 1000, text: 'his', ctx: null, voice: { ref: 'device:v1', secs: 3 } });
    await deviceDb.kv.put({ key: 'journal.copy', value: { user: 'sam', copy: 'c' } });
    await next('amina');
    expect(asked()).toMatchObject({ pages: 1, taken: true }); // only what was there before he took it
    await answerWhose('amina', true);
    expect(await pages()).toEqual(['hers']);
    expect(await deviceDb.kv.get('journal.copy')).toBeUndefined(); // his key doesn't come with it
    await next('sam');
    expect(asked()).toMatchObject({ pages: 1, taken: true }); // told once, in case she was the one mistaken
    await answerWhose('sam', false);
    expect(await pages()).toEqual(['his']);
    expect(await deviceDb.voices.count()).toBe(1); // its recording came along
    await next('amina');
    expect(asked()).toBeNull();
  });

  it('taking it back brings along what you wrote meanwhile', async () => {
    used('amina', 'sam');
    await shared('old');
    await openJournal('sam');
    await answerWhose('sam', true);
    await next('amina');
    await answerWhose('amina', true);
    await next('sam');
    await answerWhose('sam', false);
    await journalRepo.add('new');
    expect(await pages()).toEqual(['new']);
    await next('amina');
    expect(await pages()).toEqual(['old']);
  });

  it('whoever holds the key to its locked copy is its owner', async () => {
    used('amina', 'sam');
    await shared('hers');
    const db = new NiamindDB(LEGACY);
    await db.kv.put({ key: 'journal.copy', value: { user: 'amina', copy: 'c' } });
    db.close();
    await openJournal('amina');
    expect([asked(), await pages()]).toEqual([null, ['hers']]);
  });

  it('a different account in the same page starts the page again', async () => {
    const reload = vi.spyOn(page, 'reload').mockImplementation(() => undefined);
    await openJournal('amina');
    await openJournal('sam');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(useWhose.getState().user).toBe('amina');
    reload.mockRestore();
  });
});
