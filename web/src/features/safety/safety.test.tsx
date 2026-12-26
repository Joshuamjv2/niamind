import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/server';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { api } from '@/data/api';
import { emptyBook } from '@/data/journal/book';

beforeEach(() => server.use(...signedInHandlers()));
afterEach(async () => {
  emptyBook();
});

const card = async (text: RegExp | string) => (await screen.findByText(text)).closest('article') as HTMLElement;

describe('reporting', () => {
  it('a post: pick why, send, and it’s gone for you', async () => {
    renderApp('/out-there');
    const c = await card(/It has not stopped raining/);
    await userEvent.click(within(c).getByRole('button', { name: /More for .*’s post/ }));
    await userEvent.click(
      within(await screen.findByRole('dialog', { name: /’s post$/ })).getByRole('button', { name: 'Report this post' }),
    );
    const sheet = await screen.findByRole('dialog', { name: 'Report this post' });
    expect(within(sheet).getByRole('button', { name: 'Send report' })).toBeDisabled();
    await userEvent.click(within(sheet).getByRole('radio', { name: 'Someone may be in danger' }));
    expect(within(sheet).getByRole('link', { name: '999' })).toHaveAttribute('href', 'tel:999');
    await userEvent.click(within(sheet).getByRole('radio', { name: 'Unkind or bullying' }));
    expect(within(sheet).queryByRole('link', { name: '999' })).toBeNull();
    // none of these: say what
    await userEvent.click(within(sheet).getByRole('radio', { name: 'Something else' }));
    const send = within(sheet).getByRole('button', { name: 'Send report' });
    expect(send).toBeDisabled();
    const words = within(sheet).getByRole('textbox', { name: 'What’s wrong?' });
    await userEvent.type(words, 'He asks for money');
    expect(send).toBeEnabled();
    expect(within(sheet).queryByText(/ left$/)).toBeNull();
    await userEvent.clear(words);
    await userEvent.click(words);
    await userEvent.paste('a'.repeat(450));
    expect(within(sheet).getByText('50 left')).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole('radio', { name: 'Seems under 18' }));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Send report' }));
    expect(await screen.findByText('Thank you. The Niamind team will look at it.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(/It has not stopped raining/)).toBeNull());
  });
});

describe('blocking', () => {
  it('from a post: asks once, then their posts go', async () => {
    renderApp('/out-there');
    const c = await card(/It has not stopped raining/);
    await userEvent.click(within(c).getByRole('button', { name: /More for .*’s post/ }));
    const menu = await screen.findByRole('dialog', { name: /’s post$/ });
    const blockItem = within(menu).getByRole('button', { name: /^Block / });
    const name = blockItem.textContent!.replace('Block ', '');
    await userEvent.click(blockItem);
    const sure = await screen.findByRole('dialog', { name: `Block ${name}?` });
    await userEvent.click(within(sure).getByRole('button', { name: 'Block' }));
    expect(await screen.findByText(`${name} is blocked.`)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(/It has not stopped raining/)).toBeNull());
    expect((await api.blocked()).map((p) => p.name)).toEqual([name]);
  });

  it('Settings lists who you blocked, with Unblock', async () => {
    const [someone] = (await api.feed(undefined, [])).filter((p) => !p.mine);
    await api.blockPerson(someone!.authorId);
    renderApp('/settings');
    const card = (await screen.findByRole('heading', { name: 'Blocked people' })).closest('section')!;
    await userEvent.click(within(card as HTMLElement).getByRole('button', { name: 'Unblock' }));
    expect(await screen.findByText(`${someone!.author.name} is unblocked.`)).toBeInTheDocument();
    expect(await api.blocked()).toEqual([]);
  });
});
