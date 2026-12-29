import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/server';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { api } from '@/data/api';
import { emojiApi, type MadeEmoji } from '@/data/api/emojis';
import { useEmojiSheet } from './data';
import { Emojied } from './Emojied';
import { mockTiming } from '@/data/api/mockDb';
import { madeIn, pieces, plainEmojis, tidyName, withCodes } from './text';

beforeEach(() => {
  server.use(...signedInHandlers());
  mockTiming.chatterMs = 999_999;
});
afterEach(() => api.leaveRoom());

describe('emojis in words', () => {
  const lib = {
    emojis: [{ id: '1', code: 'rolex2', name: 'rolex', url: '', mine: true, saved: true }],
    names: { '🍵': 'mamas-tea' },
    most: 50,
  };
  it('turns names into yours when you send, and leaves the rest alone', () => {
    expect(withCodes('a :rolex: and :Mamas-tea: at 10:30:15 :who:', lib)).toBe(
      'a :rolex~rolex2: and 🍵 at 10:30:15 :who:',
    );
    expect(withCodes(':rolex:', undefined)).toBe(':rolex:');
  });
  it('finds them again', () => {
    const t = 'hi :rolex~rolex2: and :rolex~rolex2:';
    expect(pieces(t)).toEqual(['hi ', { name: 'rolex', code: 'rolex2' }, ' and ', { name: 'rolex', code: 'rolex2' }]);
    expect(madeIn(t)).toHaveLength(1);
    expect(plainEmojis(t)).toBe('hi :rolex: and :rolex:');
  });
  it('tidies names like the server does', () => {
    expect(tidyName("  Mama's  Tea!! ")).toBe('mamas-tea');
    expect(tidyName('!!!')).toBe('');
  });
});

async function talk() {
  await api.joinRoom('r1');
  await api.speak();
  renderApp('/rooms/r1');
  return within(await screen.findByRole('region', { name: 'Late night, no talking required' }));
}

describe('emojis in a room', () => {
  it('finds one by name, puts it in your message, and shows the picture once sent', async () => {
    const r = await talk();
    const box = await r.findByRole<HTMLInputElement>('textbox', { name: 'Write a message' });
    await userEvent.type(box, 'lunch ');
    await userEvent.click(r.getByRole('button', { name: 'Emojis' }));
    await userEvent.type(r.getByRole('searchbox', { name: 'Find an emoji' }), 'rol');
    await userEvent.click(await r.findByRole('button', { name: /^rolex/ }));
    // in the box it's one letter with its picture over it, and the picture goes with the letter
    expect(box.value).toHaveLength(7);
    expect(await r.findByRole('img', { name: 'rolex' })).toBeInTheDocument();
    fireEvent.change(box, { target: { value: 'lunch ' } });
    expect(r.queryByRole('img', { name: 'rolex' })).toBeNull();
    await userEvent.click(r.getByRole('button', { name: /^rolex/ }));
    await userEvent.click(r.getByRole('button', { name: 'Send' }));
    expect(await r.findByRole('img', { name: 'rolex' })).toBeInTheDocument();
    expect((await api.roomView('r1'))!.messages[0]!.text).toBe('lunch :rolex~rolex2:');
  });

  it('puts an emoji on a message and takes it off, with names and no numbers', async () => {
    const r = await talk();
    await api.sendRoomMessage('Who has tea?');
    await userEvent.click(await r.findByRole('button', { name: 'Who has tea?' }, { timeout: 8000 }));
    await userEvent.click(
      within(r.getByRole('group', { name: 'Put an emoji on it' })).getByRole('button', { name: '❤️' }),
    );
    const heart = await r.findByRole('button', { name: '❤️, from You' });
    expect(heart).toHaveAttribute('aria-pressed', 'true');
    expect(heart.textContent).toBe('❤️');
    await userEvent.click(heart);
    await waitFor(() => expect(r.queryByRole('button', { name: '❤️, from You' })).toBeNull());

    // one from your own, through the full list
    await userEvent.click(r.getByRole('button', { name: 'Who has tea?' }));
    await userEvent.click(r.getByRole('button', { name: 'Another emoji' }));
    await userEvent.click(await r.findByRole('button', { name: 'rolex' }));
    expect(await r.findByRole('button', { name: 'rolex, from You' })).toBeInTheDocument();
    expect(r.queryByRole('searchbox', { name: 'Find an emoji' })).toBeNull();
  }, 20_000);

  it('goes away with the ✕, or Escape, and leaves what you were in', async () => {
    const r = await talk();
    const find = { name: 'Find an emoji' };
    await userEvent.click(await r.findByRole('button', { name: 'Emojis' }));
    await userEvent.click(r.getByRole('button', { name: 'Close emojis' }));
    expect(r.queryByRole('searchbox', find)).toBeNull();
    await userEvent.click(r.getByRole('button', { name: 'Emojis' }));
    expect(r.getByRole('searchbox', find)).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(r.queryByRole('searchbox', find)).toBeNull();
    expect(r.getByRole('textbox', { name: 'Write a message' })).toBeInTheDocument();
  });

  it('lets you add someone else’s to your own', async () => {
    const r = await talk();
    await api.sendRoomMessage(':boda~boda22:');
    await userEvent.click(await r.findByRole('button', { name: 'boda' }, { timeout: 8000 }));
    await userEvent.click(await r.findByRole('button', { name: /Save or send/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Add to my emojis' }));
    await waitFor(async () => expect((await emojiApi.library()).emojis.map((e) => e.name)).toContain('boda'));
  }, 20_000);

  it('sends one to a friend, once', async () => {
    const send = vi.spyOn(emojiApi, 'send');
    renderApp('/');
    act(() => useEmojiSheet.getState().openMade('boda22'));
    const sheet = await screen.findByRole('dialog', { name: 'Emoji' });
    const [face] = within(await within(sheet).findByRole('list', { name: 'Send to a friend' })).getAllByRole('button');
    const name = face!.textContent!;
    await userEvent.click(face!);
    await userEvent.click(within(sheet).getByRole('button', { name: /^Send to / }));
    await waitFor(() => expect(send).toHaveBeenCalledWith('boda22', [expect.any(String)]));
    act(() => useEmojiSheet.getState().openMade('boda22'));
    expect(await screen.findByRole('button', { name: new RegExp(`${name}, sent$`) })).toBeDisabled();
  });
});

it('holds its place while its picture comes, and never shows its name first', async () => {
  let come: (found: MadeEmoji[]) => void = () => undefined;
  vi.spyOn(emojiApi, 'find').mockReturnValue(new Promise((ok) => (come = ok)));
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <Emojied text="lunch :boda~boda22:" still />
    </QueryClientProvider>,
  );
  expect(screen.getByRole('img', { name: 'boda' })).toBeInTheDocument();
  expect(container).toHaveTextContent(/^lunch$/);
  await waitFor(() => expect(emojiApi.find).toHaveBeenCalled());
  come([{ id: 'e2', code: 'boda22', name: 'boda', url: 'boda.png', mine: false, saved: false }]);
  await waitFor(() => expect(container.querySelector('img')).toHaveAttribute('src', 'boda.png'));
  // the picture itself is gone: the name after all
  fireEvent.error(container.querySelector('img')!);
  expect(container).toHaveTextContent('lunch :boda:');
});
