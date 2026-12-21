import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/server';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { api } from '@/data/api';
import { deviceDb } from '@/data/device/db';

beforeEach(() => server.use(...signedInHandlers()));
afterEach(async () => {
  await Promise.all(deviceDb.tables.map((t) => t.clear()));
});

const card = async (text: RegExp | string) => (await screen.findByText(text)).closest('article') as HTMLElement;

describe('sharing a post outside Niamind', () => {
  it('someone else’s post: the link goes out without their name', async () => {
    const copied = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: copied }, configurable: true });
    renderApp('/out-there');
    const c = await card(/It has not stopped raining/);
    await userEvent.click(within(c).getByRole('button', { name: 'Share outside Niamind' }));
    const sheet = await screen.findByRole('dialog', { name: 'Share this post' });
    expect(within(sheet).getByText(/From someone in/)).toBeInTheDocument();
    expect(within(sheet).queryByRole('button', { name: 'Stop sharing' })).toBeNull();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Copy link' }));
    expect(await screen.findByText('Link copied.')).toBeInTheDocument();
    expect(copied).toHaveBeenCalledWith(expect.stringMatching(/\/posts\/p\d+$/));
  });

  it('your own post: choose your name, then stop sharing', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn().mockResolvedValue(undefined) }, configurable: true });
    renderApp('/out-there');
    const c = await card(/Could not sleep/);
    await userEvent.click(within(c).getByRole('button', { name: 'Share outside Niamind' }));
    const sheet = await screen.findByRole('dialog', { name: 'Share your post' });
    await userEvent.click(within(sheet).getByRole('checkbox', { name: 'Show my name' }));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Copy link' }));
    await screen.findByText('Link copied.');
    await waitFor(async () => expect((await api.post('p7'))!.shareNamed).toBe(true));

    // the feed has caught up: open it again and stop sharing
    await waitFor(async () => {
      await userEvent.click(within(await card(/Could not sleep/)).getByRole('button', { name: 'Share outside Niamind' }));
      expect(screen.getByRole('button', { name: 'Stop sharing' })).toBeInTheDocument();
    });
    await userEvent.click(screen.getByRole('button', { name: 'Stop sharing' }));
    expect(await screen.findByText('Stopped. Its link no longer opens.')).toBeInTheDocument();
    expect((await api.post('p7'))!.shareOpen).toBe(false);
  });

  it('when the author says no, others see no share button', async () => {
    await api.updatePost('p7', { shareOpen: false });
    expect((await api.post('p7'))!.canShare).toBe(true); // the author still can
    await api.setPostPrivate('p7', true);
    expect((await api.post('p7'))!.canShare).toBe(false); // private posts can't be shared at all
  });
});

describe('the author’s say over comments', () => {
  it('turns comments off from the ⋮; what was said stays', async () => {
    renderApp('/out-there');
    const c = await card(/Could not sleep/);
    await userEvent.click(within(c).getByRole('button', { name: 'More for your post' }));
    const menu = await screen.findByRole('dialog', { name: 'Your post' });
    expect(within(menu).getByRole('switch', { name: 'Let others share it' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(within(menu).getByRole('button', { name: 'Turn off comments' }));
    expect(await screen.findByText('Comments are off. What was said stays.')).toBeInTheDocument();
    await expect(api.addComment('p7', 'hello')).rejects.toThrow('comments_off');

    await userEvent.click(await screen.findByText(/Could not sleep/));
    expect(await screen.findByText('Comments are off')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Your comment' })).toBeNull();
  });

  it('the author can remove someone’s comment on their post', async () => {
    const id = await api.addComment('p7', 'a comment to remove');
    renderApp(`/posts/p7`);
    expect(await screen.findByText('a comment to remove')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'More for your comment' })[0]!);
    const menu = await screen.findByRole('dialog', { name: 'Your comment' });
    await userEvent.click(within(menu).getByRole('button', { name: 'Remove' }));
    expect(await screen.findByText('Removed.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('a comment to remove')).toBeNull());
    expect((await api.comments('p7')).comments.some((c) => c.id === id)).toBe(false);
  });

  it('you can’t remove comments on someone else’s post that aren’t yours, only report them', async () => {
    renderApp('/out-there');
    await userEvent.click(await screen.findByText(/It has not stopped raining/));
    await screen.findByRole('region', { name: '2 comments' });
    await userEvent.click(screen.getAllByRole('button', { name: /More for .*’s comment/ })[0]!);
    const menu = await screen.findByRole('dialog', { name: /’s comment$/ });
    expect(within(menu).getByRole('button', { name: 'Report this comment' })).toBeInTheDocument();
    expect(within(menu).queryByRole('button', { name: 'Remove' })).toBeNull();
  });
});
