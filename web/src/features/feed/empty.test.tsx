import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/server';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { db } from '@/data/api/mock/state';
import { PEOPLE } from '@/mocks/data';
import { deviceDb } from '@/data/device/db';

beforeEach(() => server.use(...signedInHandlers()));
afterEach(async () => {
  await Promise.all(deviceDb.tables.map((t) => t.clear()));
});

describe('pages with nothing on them yet', () => {
  it('a quiet space is ready to write on, and opens the composer on what you tapped', async () => {
    db.posts = [];
    renderApp('/out-there?space=night');
    const card = await screen.findByRole('region', { name: 'No posts yet' });
    await userEvent.click(within(card).getByRole('button', { name: 'List' }));
    let sheet = await screen.findByRole('dialog', { name: 'Post to a space' });
    expect(within(sheet).getByRole('textbox', { name: 'List title' })).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Close' }));

    const picker = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    await userEvent.click(within(card).getByRole('button', { name: 'Photo' }));
    sheet = await screen.findByRole('dialog', { name: 'Post to a space' });
    expect(picker).toHaveBeenCalledTimes(1);
    picker.mockRestore();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Close' }));

    await userEvent.click(within(card).getByRole('button', { name: /Say the first thing/ }));
    expect(await screen.findByRole('textbox', { name: 'What you want to say' })).toHaveFocus();
  });

  it('your profile offers a post, and Kept a way to find some', async () => {
    db.posts = [];
    renderApp('/profile');
    expect(await screen.findByRole('button', { name: 'Write a post' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Kept/ }));
    expect(await screen.findByRole('link', { name: 'See what’s out there' })).toBeInTheDocument();
  });

  it('a friend with no posts: write to them; someone who isn’t a friend: no such button', async () => {
    db.posts = [];
    const first = renderApp('/people/sam');
    expect(await screen.findByRole('link', { name: 'Write to Sam' })).toBeInTheDocument();
    first.unmount();
    renderApp('/people/wanjiru');
    expect(await screen.findByText('Wanjiru hasn’t posted here yet')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^Write to/ })).toBeNull();
  });

  it('no friends: a way to your spaces, and letters stay quiet', async () => {
    db.friends = [];
    db.letters = [];
    renderApp('/circle');
    expect(await screen.findByRole('link', { name: 'Go to your spaces' })).toBeInTheDocument();
    expect(screen.getByText('No letters yet.')).toBeInTheDocument();
  });

  it('many friends: the share sheet gets a search box', async () => {
    db.friends = PEOPLE.map((p) => p.id);
    renderApp('/out-there');
    const c = (await screen.findByText(/It has not stopped raining/)).closest('article') as HTMLElement;
    await userEvent.click(within(c).getByRole('button', { name: 'Share this post' }));
    const sheet = await screen.findByRole('dialog', { name: 'Share this post' });
    await userEvent.click(await within(sheet).findByRole('button', { name: 'Sam' }));
    await userEvent.type(within(sheet).getByRole('searchbox', { name: 'Find a friend' }), 'rut');
    expect(within(sheet).queryByRole('button', { name: 'Amber' })).toBeNull();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Ruth' }));
    // someone picked before searching stays picked
    expect(within(sheet).getByRole('button', { name: 'Send to Sam and Ruth' })).toBeInTheDocument();
  });
});
