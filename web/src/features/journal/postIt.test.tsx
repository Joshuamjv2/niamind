import { colorOf } from './NotesTab';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/server';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { api } from '@/data/api';
import { emptyBook, journalRepo, quickRepo, voiceRepo } from '@/data/journal/book';
import { VoicePlayer } from '@/features/voice/VoicePlayer';
import { render } from '@testing-library/react';
import { useRoomUi } from '@/features/rooms/roomStore';

beforeEach(async () => {
  server.use(...signedInHandlers());
  emptyBook();
});

describe('posting from your journal', () => {
  it('a notebook page goes out looking the way it does in your notebook', async () => {
    await journalRepo.add('The light this morning was gold.', null, {
      font: 'hand',
      size: 'big',
      align: 'center',
      bg: '#CBEAE4',
    });
    const create = vi.spyOn(api, 'createPost');
    const user = userEvent.setup();
    renderApp('/journal?tab=notebook');
    await user.click(await screen.findByRole('button', { name: /^Post the page from/ }));
    const box = await screen.findByRole('textbox', { name: 'What you want to say' });
    expect(box).toHaveValue('The light this morning was gold.');
    const sheet = box.closest('dialog') as HTMLElement;
    await waitFor(() => expect(within(sheet).getByRole('button', { name: 'Post' })).toBeEnabled()); // once your spaces are in
    await user.click(within(sheet).getByRole('button', { name: 'Post' }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    await waitFor(() => expect(useRoomUi.getState().composeSpace).toBeUndefined()); // posted and closed
    expect(create.mock.calls[0]![0]).toMatchObject({
      kind: 'words',
      text: 'The light this morning was gold.',
      words: { font: 'hand', size: 'big', align: 'center', bg: '#CBEAE4' },
    });
  });

  it('a sticky note goes out on its own colour', async () => {
    await quickRepo.add('Call grandma');
    const create = vi.spyOn(api, 'createPost');
    const user = userEvent.setup();
    renderApp('/journal?tab=notes');
    await user.click(await screen.findByRole('button', { name: 'Note: Call grandma' }));
    await user.click(await screen.findByRole('button', { name: 'Post it' }));
    const box = await screen.findByRole('textbox', { name: 'What you want to say' });
    expect(box).toHaveValue('Call grandma');
    const sheet = box.closest('dialog') as HTMLElement;
    await waitFor(() => expect(within(sheet).getByRole('button', { name: 'Post' })).toBeEnabled()); // once your spaces are in
    await user.click(within(sheet).getByRole('button', { name: 'Post' }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    await waitFor(() => expect(useRoomUi.getState().composeSpace).toBeUndefined()); // posted and closed
    const note = (await quickRepo.list())[0]!;
    expect(create.mock.calls[0]![0]).toMatchObject({
      kind: 'words',
      text: 'Call grandma',
      words: { bg: colorOf(note.id), font: 'plain' },
    });
  });

  it('your kept posts live on your profile, for you alone; old journal links go there', async () => {
    const all = await api.feed(undefined, []);
    await api.keepPost(all[0]!.id, true);
    const { router } = renderApp('/journal?tab=kept');
    await waitFor(() => expect(router.state.location.pathname).toBe('/profile'));
    expect(await screen.findByRole('button', { name: 'Kept, only you see these', pressed: true })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Kept. Tap to let go' })).toBeInTheDocument();
  });

  it('the journal has five ribbons, Note to self among them', async () => {
    renderApp('/journal');
    const nav = await screen.findByRole('navigation', { name: 'Journal sections' });
    expect(
      within(nav)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Notebook', 'Notes', 'To-do', 'Album', 'Note to self']);
  });
});

describe('removing a voice note', () => {
  it('asks first, and it still plays while you decide', async () => {
    const id = await voiceRepo.add(new Blob(['x'], { type: 'audio/webm' }), 4);
    const removed = vi.fn();
    const user = userEvent.setup();
    render(<VoicePlayer voice={{ ref: `device:${id}`, secs: 4 }} onRemove={removed} />);
    await user.click(await screen.findByRole('button', { name: 'Remove' }));
    const ask = screen.getByRole('group', { name: 'Remove this voice note?' });
    expect(screen.getByRole('button', { name: /^Play voice note/ })).toBeEnabled();
    await user.click(within(ask).getByRole('button', { name: 'Keep' }));
    expect(removed).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    await user.click(screen.getByRole('button', { name: 'Remove it' }));
    expect(removed).toHaveBeenCalledOnce();
  });
});
