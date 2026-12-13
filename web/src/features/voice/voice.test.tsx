import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/server';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { api } from '@/data/api';
import { mockTiming } from '@/data/api/mockDb';
import { deviceDb } from '@/data/device/db';
import { FRESH, useWriting } from '@/features/journal/draftStore';
import { deviceTransport, localVoiceId, voiceTransport } from './transport';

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
  await Promise.all(deviceDb.tables.map((t) => t.clear()));
});

async function record(scope: HTMLElement | typeof screen, label: string) {
  await userEvent.click(within(scope as HTMLElement).getByRole('button', { name: label }));
  await userEvent.click(await within(scope as HTMLElement).findByRole('button', { name: /^Stop recording/ }));
}

describe('the transport', () => {
  it('keeps the sound on the device and hands out only a reference', async () => {
    expect(voiceTransport).toBe(deviceTransport);
    const v = await voiceTransport.send(new Blob(['x']), 5);
    expect(v.ref).toMatch(/^device:/);
    expect(v.secs).toBe(5);
    expect(await deviceDb.voices.get(localVoiceId(v)!)).toBeTruthy();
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
    await waitFor(async () => expect((await deviceDb.journal.toArray())[0]?.voice?.secs).toBe(12));
    expect(await screen.findByRole('button', { name: 'Play voice note, 0:12' })).toBeInTheDocument();
  });

  it('discarding a page forgets its recording', async () => {
    renderApp('/journal?tab=notebook');
    await userEvent.click(await screen.findByRole('button', { name: 'New page' }));
    await record(document.body, 'Add a voice note');
    await waitFor(async () => expect(await deviceDb.voices.count()).toBe(1));
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    await waitFor(async () => expect(await deviceDb.voices.count()).toBe(0));
  });
});

describe('voice in a room', () => {
  it('sends a voice note once you are speaking', async () => {
    await api.joinRoom('r1');
    await api.speak();
    renderApp('/rooms/r1');
    const r = await screen.findByRole('region', { name: 'Late night, no talking required' });
    await record(r, 'Send a voice note');
    expect(await within(r).findByRole('button', { name: 'Play voice note, 0:12' })).toBeInTheDocument();
    const msgs = (await api.roomView('r1'))!.messages;
    expect(msgs.at(-1)!.voice).toMatchObject({ secs: 12 });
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
    await userEvent.click(within(sheet).getByRole('button', { name: 'Post' }));
    await waitFor(async () => expect((await api.myPosts())[0]).toMatchObject({ kind: 'voice', voice: { secs: 12 } }));
    expect(await screen.findAllByRole('button', { name: /^Play voice note/ })).not.toHaveLength(0);
  });
});
