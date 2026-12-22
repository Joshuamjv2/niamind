import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/server';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { api } from '@/data/api';
import { emptyBook, journalRepo, voiceRepo } from '@/data/journal/book';
import { useRoomUi } from '@/features/rooms/roomStore';

beforeEach(async () => {
  server.use(...signedInHandlers());
  emptyBook();
});

async function pageWithVoice(text: string) {
  const blob = new Blob(['sound'], { type: 'audio/webm' });
  const id = await voiceRepo.add(blob, 7);
  await journalRepo.add(text, null, undefined, { ref: `device:${id}`, secs: 7 });
  return { id, blob };
}

describe('posting a page that has a voice note', () => {
  it('sends the voice note too, as a recording with the page’s words', async () => {
    const { id } = await pageWithVoice('Said it out loud.');
    const upload = vi
      .spyOn(api, 'uploadVoice')
      .mockResolvedValue({ ref: 'voice:abc', secs: 7, url: 'https://cdn.test/abc.m4a' });
    const create = vi.spyOn(api, 'createPost');
    const user = userEvent.setup();
    renderApp('/journal?tab=notebook');
    await user.click(await screen.findByRole('button', { name: /^Post the page from/ }));
    const line = await screen.findByRole('textbox', { name: 'A line about it (optional)' });
    expect(line).toHaveValue('Said it out loud.');
    const sheet = line.closest('dialog') as HTMLElement;
    expect(within(sheet).getByRole('button', { name: 'Recording', pressed: true })).toBeInTheDocument();
    expect(within(sheet).getByRole('checkbox', { name: 'This recording is mine' })).toBeChecked();
    await waitFor(() => expect(within(sheet).getByRole('button', { name: 'Post' })).toBeEnabled());
    await user.click(within(sheet).getByRole('button', { name: 'Post' }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(upload).toHaveBeenCalledTimes(1);
    expect(upload.mock.calls[0]![1]).toBe(7);
    expect(upload.mock.calls[0]![0]).toBeTruthy();
    expect(create.mock.calls[0]![0]).toMatchObject({
      kind: 'voice',
      text: 'Said it out loud.',
      voice: { ref: 'voice:abc', secs: 7 },
    });
    await waitFor(() => expect(useRoomUi.getState().composeSpace).toBeUndefined());
    expect(await voiceRepo.get(id)).toBeDefined(); // the journal keeps its own copy
  });

  it('taking the voice note out of the post leaves it in the journal', async () => {
    const { id } = await pageWithVoice('Maybe just the words.');
    const user = userEvent.setup();
    renderApp('/journal?tab=notebook');
    await user.click(await screen.findByRole('button', { name: /^Post the page from/ }));
    const line = await screen.findByRole('textbox', { name: 'A line about it (optional)' });
    const sheet = line.closest('dialog') as HTMLElement;
    await user.click(within(sheet).getByRole('button', { name: 'Remove' }));
    await user.click(within(sheet).getByRole('button', { name: 'Remove it' }));
    await waitFor(() =>
      expect(within(sheet).queryByRole('button', { name: /^Play voice note/ })).not.toBeInTheDocument(),
    );
    expect(await voiceRepo.get(id)).toBeDefined();
  });
});
