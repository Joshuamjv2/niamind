import { START_FACE } from '@/ui/face';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/server';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { api } from '@/data/api';
import { mockTiming } from '@/data/api/mockDb';
import { emptyBook } from '@/data/journal/book';
import { activityText } from '@/features/home/YourPosts';
import { press } from '@/test/press';

beforeEach(() => server.use(...signedInHandlers()));
afterEach(async () => {
  emptyBook();
});

const card = async (text: RegExp | string) => (await screen.findByText(text)).closest('article') as HTMLElement;

describe('the pretend server keeps likes private', () => {
  it('only your own posts tell you who liked them', async () => {
    const mine = await api.myPosts();
    expect(mine.map((p) => p.id)).toEqual(['p7', 'p8']);
    expect(mine[0]!.likers.map((p) => p.name)).toEqual(['Amara', 'Amina', 'Sam']);
    expect(mine[0]!.newLikes).toBe(1);
    const feed = await api.feed(undefined, []);
    expect(feed.every((p) => !('likers' in p))).toBe(true);
  });

  it('a private post leaves the feed but stays in your posts', async () => {
    await api.setPostPrivate('p7', true);
    expect((await api.feed(undefined, [])).some((p) => p.id === 'p7')).toBe(false);
    expect((await api.myPosts()).find((p) => p.id === 'p7')!.private).toBe(true);
  });

  it('you cannot change someone else’s post', async () => {
    await expect(api.removePost('p1')).rejects.toThrow('not_yours');
  });

  it('words the activity line like the design', () => {
    const base = {
      id: 'x',
      spaceId: 'night',
      authorId: 'me',
      author: { id: 'me', name: 'You', handle: '@you', avatar: START_FACE },
      kind: 'words' as const,
      ago: 'now',
      commentCount: 0,
      likers: [],
      newLikes: 0,
      newComments: 0,
    };
    expect(activityText(base)).toBe('Posted. No activity yet.');
    expect(activityText({ ...base, newLikes: 1, newComments: 2 })).toBe(
      '1 new like · 2 new comments. Tap when you’ve seen it.',
    );
    expect(
      activityText({ ...base, commentCount: 1, likers: [{ id: 'a', name: 'A', handle: '@a', avatar: START_FACE }] }),
    ).toBe('1 like · 1 comment. Only you see likes.');
  });
});

describe('a post in the feed', () => {
  it('hearts stay after the feed reloads, and show no total on someone else’s post', async () => {
    renderApp('/out-there');
    const c = await card('Some nights the quiet is a kindness. Tonight it is just heavy, and that is also allowed.');
    await userEvent.click(within(c).getByRole('button', { name: 'Like this post' }));
    expect(within(c).getByRole('button', { name: 'Liked. Tap to undo' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(c).queryByText(/^\d+$/)).toBeNull();
    await waitFor(async () => expect((await api.feed(undefined, [])).find((p) => p.id === 'p1')!.liked).toBe(true));
    expect((await api.feed(undefined, [])).find((p) => p.id === 'p1')!.likeCount).toBeUndefined();
  });

  it('keep saves a post to come back to, and lets it go', async () => {
    renderApp('/out-there');
    const c = await card(/It has not stopped raining/);
    await userEvent.click(within(c).getByRole('button', { name: 'Keep' }));
    expect(await within(c).findByRole('button', { name: 'Kept. Tap to let go' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await waitFor(async () =>
      expect((await api.keptPosts()).map((p) => p.text)).toEqual([expect.stringMatching(/It has not stopped raining/)]),
    );
    await userEvent.click(within(c).getByRole('button', { name: 'Kept. Tap to let go' }));
    await waitFor(async () => expect(await api.keptPosts()).toEqual([]));
  });

  it('steps to the previous and next post from the list you came from', async () => {
    const { router } = renderApp('/out-there');
    const all = await api.feed(undefined, []);
    const c = await card(/It has not stopped raining/);
    await userEvent.click(within(c).getByText(/It has not stopped raining/));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/posts\//));
    const at = all.findIndex((p) => /It has not stopped raining/.test(p.text ?? ''));
    const nav = await screen.findByRole('navigation', { name: 'Other posts' });
    if (at === 0) expect(within(nav).getByRole('button', { name: 'Previous post' })).toBeDisabled();
    await userEvent.click(within(nav).getByRole('button', { name: 'Next post' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/posts/${all[at + 1]!.id}`));
    await userEvent.click(
      within(await screen.findByRole('navigation', { name: 'Other posts' })).getByRole('button', {
        name: 'Previous post',
      }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe(`/posts/${all[at]!.id}`));
  });

  it('tapping a post opens it full screen, with its comments under it', async () => {
    const { router } = renderApp('/out-there');
    const c = await card(/It has not stopped raining/);
    await userEvent.click(within(c).getByText(/It has not stopped raining/));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/posts\//));
    expect(await screen.findByRole('region', { name: '2 comments' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: /A post by Amina/ })).toBeInTheDocument();
  });

  it('your own post can be liked, and its count opens Liked by', async () => {
    renderApp('/out-there');
    const c = await card(/Could not sleep, so I made tea/);
    await userEvent.click(within(c).getByRole('button', { name: 'Like this post' }));
    expect(within(c).getByRole('button', { name: 'Liked. Tap to undo' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(await within(c).findByRole('button', { name: '3 likes. See who' }));
    const sheet = await screen.findByRole('dialog', { name: 'Liked by 3 people' });
    expect(within(sheet).getByText('Amara')).toBeInTheDocument();
    expect((await within(sheet).findAllByText('In your circle')).length).toBeGreaterThan(0);
  });
});

describe('comments', () => {
  it('comments and replies can be liked and unliked', async () => {
    renderApp('/out-there');
    await userEvent.click((await screen.findAllByRole('button', { name: /^Comments, \d/ }))[0]!);
    const sheet = await screen.findByRole('region', { name: /comment/ });
    const heart = (await within(sheet).findAllByRole('button', { name: 'Like this comment' }))[0]!;
    await userEvent.click(heart);
    expect(heart).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(heart);
    expect(heart).toHaveAttribute('aria-pressed', 'false');
  });

  it('Reply opens every reply and the box to answer, in one tap', async () => {
    mockTiming.replyMs = 999_999;
    renderApp('/out-there');
    const c = await card(/It has not stopped raining/);
    await userEvent.click(within(c).getByRole('button', { name: 'Comments, 6' }));
    const sheet = await screen.findByRole('region', { name: '2 comments' });
    expect(within(sheet).getByText(/Rain at 3 a.m./)).toBeInTheDocument();
    expect(within(sheet).queryByText('Coffee at 3 is brave.')).not.toBeInTheDocument();

    await userEvent.click(within(sheet).getByRole('button', { name: 'Reply to Ruth, and see 4 replies' }));
    for (const t of [
      'This is exactly the night I had too.',
      'Gone cold, but I kept it. Thank you both.',
      'Coffee at 3 is brave.',
      'Sending a warm cup across the city.',
    ]) {
      expect(within(sheet).getByText(t)).toBeInTheDocument();
    }
    const box = within(sheet).getByRole('textbox', { name: 'Reply to Ruth' });
    expect(box).toHaveFocus();
    await userEvent.type(box, 'Me too, tonight.');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Reply' }));
    expect(await within(sheet).findByText('Me too, tonight.')).toBeInTheDocument();
  });

  it('a comment with no replies says just Reply', async () => {
    renderApp('/out-there');
    const c = await card(/It has not stopped raining/);
    await userEvent.click(within(c).getByRole('button', { name: 'Comments, 6' }));
    const sheet = await screen.findByRole('region', { name: '2 comments' });
    expect(within(sheet).getByRole('button', { name: 'Reply to Sam' })).toHaveTextContent(/^Reply$/);
  });

  it('adds your own comment, and someone answers it', async () => {
    mockTiming.replyMs = 0;
    renderApp('/out-there');
    const c = await card(/Small things that helped this week/);
    await userEvent.click(within(c).getByRole('button', { name: 'Comments, 1' }));
    const sheet = await screen.findByRole('region', { name: '1 comment' });
    await userEvent.type(within(sheet).getByRole('textbox', { name: 'Your comment' }), 'Bed on time is a big one.');
    await press(() => within(sheet).getByRole('button', { name: 'Post' }));
    expect(await within(sheet).findByText('Bed on time is a big one.')).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: '2 comments' })).toBeInTheDocument();
    await waitFor(async () =>
      expect((await api.comments('p4')).comments.some((x) => x.authorId === 'sam' && x.parent)).toBe(true),
    );
  });
});

describe('your own post', () => {
  it('has a ⋮ in the feed: make it private, or delete it after asking', async () => {
    renderApp('/out-there');
    const c = await card(/Could not sleep/);
    expect(
      within(await card(/It has not stopped raining/)).queryByRole('button', { name: 'More for your post' }),
    ).not.toBeInTheDocument();
    await userEvent.click(within(c).getByRole('button', { name: 'More for your post' }));
    const menu = await screen.findByRole('dialog', { name: 'Your post' });
    await userEvent.click(within(menu).getByRole('button', { name: 'Delete' }));
    const sure = await screen.findByRole('dialog', { name: 'Delete this post?' });
    await userEvent.click(within(sure).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Deleted. It’s gone from the space.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(/Could not sleep/)).not.toBeInTheDocument());
    expect((await api.myPosts()).some((p) => p.id === 'p7')).toBe(false);
  });

  it('on its own page: make it private, and deleting it takes you back', async () => {
    const { router } = renderApp('/out-there');
    await userEvent.click(await screen.findByText(/Could not sleep/));
    await waitFor(() => expect(router.state.location.pathname).toBe('/posts/p7'));
    await screen.findByRole('heading', { name: 'Your post' });
    await userEvent.click(screen.getByRole('button', { name: 'More for your post' }));
    await userEvent.click(
      within(await screen.findByRole('dialog', { name: 'Your post' })).getByRole('button', { name: 'Make private' }),
    );
    expect(await screen.findByText('· Only me')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'More for your post' }));
    const menu = await screen.findByRole('dialog', { name: 'Your post' });
    expect(within(menu).getByRole('button', { name: 'Make public' })).toBeInTheDocument();
    await userEvent.click(within(menu).getByRole('button', { name: 'Delete' }));
    await userEvent.click(
      within(await screen.findByRole('dialog', { name: 'Delete this post?' })).getByRole('button', { name: 'Delete' }),
    );
    await waitFor(() => expect(router.state.location.pathname).not.toBe('/posts/p7'));
  });
});

describe('your posts on Home', () => {
  it('shows new activity, marks it seen, makes a post private and removes one', async () => {
    renderApp('/');
    const head = await screen.findByRole('button', { name: /your posts.*New activity/ });
    // something new: your posts move up, before what comes from friends
    const order = () =>
      screen
        .getAllByRole('region')
        .map((r) => r.getAttribute('aria-label'))
        .filter((n) => n === 'your posts' || n === 'from friends');
    expect(order()).toEqual(['your posts', 'from friends']);
    await userEvent.click(head);
    const section = screen.getByRole('region', { name: 'your posts' });
    expect(within(section).getByRole('button', { name: '+ New post' })).toBeInTheDocument();
    const activity = await within(section).findByRole('button', { name: /New activity: 1 new like · 1 new comment/ });
    await userEvent.click(activity);
    await waitFor(() => expect(order()).toEqual(['from friends', 'your posts'])); // seen: back down

    const moved = screen.getByRole('region', { name: 'your posts' });
    const first = (await within(moved).findByText(/Could not sleep/)).closest('article') as HTMLElement;
    await userEvent.click(within(first).getByRole('button', { name: 'Make private' }));
    expect(await within(first).findByText('Only me')).toBeInTheDocument();

    const second = within(moved).getByText('Before the interview').closest('article') as HTMLElement;
    await userEvent.click(within(second).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(within(moved).queryByText('Before the interview')).not.toBeInTheDocument());
  });

  it('tapping one of your posts opens it, like in the feed, with arrows through your posts', async () => {
    const { router } = renderApp('/');
    const head = await screen.findByRole('button', { name: /your posts.*New activity/ });
    if (head.getAttribute('aria-expanded') !== 'true') await userEvent.click(head);
    const section = screen.getByRole('region', { name: 'your posts' });
    const post = await within(section).findByText(/Could not sleep/);
    // a button on the card still does its own thing
    const card = post.closest('article') as HTMLElement;
    expect(within(card).getByRole('button', { name: 'Make private' })).toBeInTheDocument();
    await userEvent.click(post);
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/posts\/.+/));
    expect(await screen.findByRole('heading', { name: 'Your post' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Other posts' })).toBeInTheDocument();
  });

  it('photos on your posts open in the viewer', async () => {
    const feed = await api.feed(undefined, []);
    const withPhotos = feed.find((p) => p.photos?.length)!;
    vi.spyOn(api, 'myPosts').mockResolvedValue([
      { ...withPhotos, id: 'p7', mine: true, likers: [], newLikes: 0, newComments: 0 },
    ]);
    const { router } = renderApp('/');
    const head = await screen.findByRole('button', { name: /^your posts/ });
    if (head.getAttribute('aria-expanded') !== 'true') await userEvent.click(head);
    const section = screen.getByRole('region', { name: 'your posts' });
    await userEvent.click(await within(section).findByRole('button', { name: /^Open the photo|^Open photo 1/ }));
    expect(await screen.findByRole('dialog', { name: /Photo 1 of/ })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/'); // the photo, not the post page
    vi.restoreAllMocks();
  });
});
