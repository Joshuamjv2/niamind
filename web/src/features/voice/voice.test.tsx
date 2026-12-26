import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/server';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { api } from '@/data/api';
import { mockTiming } from '@/data/api/mockDb';
import { book, emptyBook } from '@/data/journal/book';
import { FRESH, useWriting } from '@/features/journal/draftStore';
import { journalTransport, localVoiceId, voiceTransport } from './transport';
import { press } from '@/test/press';

// No microphone in tests: a pretend recorder that hands back a 12-second clip.
vi.mock('./recorder', () => ({
  canRecord: () => true,
  startRecording: async () => ({ stop: async () => ({ blob: new Blob(['sound'], { type: 'audio/webm' }), secs: 12 }) }),
}));

beforeEach(() => {
  server.use(...signedInHandlers());
  mockTiming.chatterMs = 999_999;
});
afterEach(async () => {
  useWriting.getState().set(FRESH);
  await api.leaveRoom();
  emptyBook();
});

async function record(scope: HTMLElement | typeof screen, label: string) {
  await userEvent.click(within(scope as HTMLElement).getByRole('button', { name: label }));
  await userEvent.click(await within(scope as HTMLElement).findByRole('button', { name: /^Stop recording/ }));
}

describe('the transport', () => {
  it('puts the sound in the journal and hands out only a reference', async () => {
    expect(voiceTransport).toBe(journalTransport);
    const v = await voiceTransport.send(new Blob(['x']), 5);
    expect(v.ref).toMatch(/^device:/);
    expect(v.secs).toBe(5);
    expect(await book.voices.get(localVoiceId(v)!)).toBeTruthy();
    expect(localVoiceId({ ref: 'media:abc', secs: 1 })).toBeNull();
  });
});

describe('voice in the notebook', () => {
  it('a page can be just a voice note', async () => {
    renderApp('/journal?tab=notebook');
    await userEvent.click(await screen.findByRole('button', { name: 'New page' }));
    await record(document.body, 'Add a voice note');
    expect(await screen.findByRole('button', { name: 'Play voice note, 0:12' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save page' }));
    await waitFor(async () => expect((await book.journal.toArray())[0]?.voice?.secs).toBe(12));
    expect(await screen.findByRole('button', { name: 'Play voice note, 0:12' })).toBeInTheDocument();
  });

  it('discarding a page forgets its recording', async () => {
    renderApp('/journal?tab=notebook');
    await userEvent.click(await screen.findByRole('button', { name: 'New page' }));
    await record(document.body, 'Add a voice note');
    await waitFor(async () => expect(await book.voices.count()).toBe(1));
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    await waitFor(async () => expect(await book.voices.count()).toBe(0));
  });
});

describe('voice in a room', () => {
  const talk = async () => {
    await api.joinRoom('r1');
    await api.speak();
    renderApp('/rooms/r1');
    const r = within(await screen.findByRole('region', { name: 'Late night, no talking required' }));
    await userEvent.click(r.getByRole('button', { name: 'Record a voice note' }));
    return r;
  };
  const sounds = async () => (await api.roomView('r1'))!.messages.filter((m) => m.voice).length;

  it('stops to listen first, and only goes when you send it', async () => {
    const r = await talk();
    await waitFor(() => expect(r.queryByRole('textbox', { name: 'Write a message' })).toBeNull()); // it has the bar to itself
    await userEvent.click(await r.findByRole('button', { name: 'Stop and listen' }));
    const mine = within(await r.findByRole('group', { name: 'Your voice note' }));
    expect(await mine.findByRole('button', { name: 'Play voice note, 0:12' })).toBeInTheDocument();
    expect(await sounds()).toBe(0);
    await userEvent.click(mine.getByRole('button', { name: 'Send the voice note' }));
    await waitFor(async () => expect(await sounds()).toBe(1));
    expect(r.getByRole('textbox', { name: 'Write a message' })).toBeInTheDocument();
    expect(await r.findByRole('button', { name: 'Play voice note, 0:12' })).toBeInTheDocument();
  });

  it('sends straight from recording, or is thrown away', async () => {
    const r = await talk();
    await userEvent.click(await r.findByRole('button', { name: 'Send the voice note' }));
    await waitFor(async () => expect(await sounds()).toBe(1));
    await userEvent.click(r.getByRole('button', { name: 'Record a voice note' }));
    await userEvent.click(await r.findByRole('button', { name: 'Stop and listen' }));
    await userEvent.click(await r.findByRole('button', { name: 'Delete the voice note' }));
    expect(r.getByRole('textbox', { name: 'Write a message' })).toBeInTheDocument();
    expect(await sounds()).toBe(1);
  });
});

describe('a recording post', () => {
  it('needs "This recording is mine" before it can go out', async () => {
    renderApp('/out-there?space=night');
    await userEvent.click(await screen.findByRole('button', { name: 'Post here' }));
    const sheet = await screen.findByRole('dialog', { name: 'Post to a space' });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Recording' }));
    await record(sheet, 'Record a voice note');
    expect(within(sheet).getByRole('button', { name: 'Post' })).toBeDisabled();
    await userEvent.click(within(sheet).getByRole('checkbox', { name: 'This recording is mine' }));
    await press(() => within(sheet).getByRole('button', { name: 'Post' }));
    await waitFor(async () => expect((await api.myPosts())[0]).toMatchObject({ kind: 'voice', voice: { secs: 12 } }));
    expect(await screen.findAllByRole('button', { name: /^Play voice note/ })).not.toHaveLength(0);
  });
});
