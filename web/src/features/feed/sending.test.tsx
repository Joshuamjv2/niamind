import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/server';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { api } from '@/data/api';
import { db } from '@/data/api/mock/state';
import { deviceDb } from '@/data/device/db';

beforeEach(() => server.use(...signedInHandlers()));
afterEach(async () => {
  await Promise.all(deviceDb.tables.map((t) => t.clear()));
});

const openShare = async (text: RegExp) => {
  const c = (await screen.findByText(text)).closest('article') as HTMLElement;
  await userEvent.click(within(c).getByRole('button', { name: 'Share this post' }));
  return screen.findByRole('dialog', { name: 'Share this post' });
};

describe('sending a post to a friend', () => {
  it('tap faces, pick a line, send; the same friend can’t get it twice', async () => {
    const spy = vi.spyOn(api, 'sendPost');
    renderApp('/out-there');
    let sheet = await openShare(/It has not stopped raining/);
    expect(within(sheet).queryByRole('button', { name: /^Send to/ })).toBeNull(); // nothing picked yet
    await userEvent.click(await within(sheet).findByRole('button', { name: 'Sam' }));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Ruth' }));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Thought of you' }));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Send to Sam and Ruth' }));
    expect(await screen.findByText('Sent to Sam and Ruth.')).toBeInTheDocument();
    expect(spy).toHaveBeenCalledWith('p2', ['sam', 'ruth'], 'thought');

    sheet = await openShare(/It has not stopped raining/);
    expect(await within(sheet).findByRole('button', { name: 'Sam, sent' })).toBeDisabled();
    expect(within(sheet).getByRole('button', { name: 'Amber' })).toBeEnabled();
  });

  it('never offers the writer their own post, or anything with no friends', async () => {
    renderApp('/out-there');
    const sheet = await openShare(/Some nights the quiet/); // Amara's
    await within(sheet).findByRole('button', { name: 'Sam' });
    expect(within(sheet).queryByRole('button', { name: 'Amara' })).toBeNull();
  });

  it('arrives as one line on Home; opened, it shows no writer, and leaves Home', async () => {
    renderApp('/');
    await userEvent.click((await within(await screen.findByRole('region', { name: 'from friends' })).findByText('Sam sent you a post')).closest('a')!);
    expect(await screen.findByRole('heading', { name: 'From Sam' })).toBeInTheDocument();
    expect(screen.getByText(/It has been a year/)).toBeInTheDocument();
    expect(screen.getByText(/^Someone in/)).toBeInTheDocument();
    expect(screen.queryByText('Ruth')).toBeNull();
    await waitFor(async () => expect(await api.sentToMe()).toEqual([]));
  });

  it('says so when the post is gone', async () => {
    db.posts = db.posts.filter((p) => p.id !== 'p6');
    renderApp('/sent/sent1');
    expect(await screen.findByText('This post isn’t here any more.')).toBeInTheDocument();
  });
});
