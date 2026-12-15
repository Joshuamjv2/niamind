import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/server';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { api, FEED_PAGE } from '@/data/api';
import { feedSeenAt, markFeedSeen, newCount } from './feedSeen';

beforeEach(() => {
  server.use(...signedInHandlers());
  localStorage.removeItem('nm.feedSeenAt');
});

const texts = () => [...document.querySelectorAll('article')].map((a) => a.textContent ?? '');

describe('knowing where you got up to', () => {
  it('counts the new posts at the top', () => {
    const posts = [{ createdAt: '2026-12-15T09:00:00Z' }, { createdAt: '2026-12-15T08:00:00Z' }, { createdAt: '2026-12-15T07:00:00Z' }];
    expect(newCount(posts, null)).toBe(3);
    expect(newCount(posts, '2026-12-15T08:00:00Z')).toBe(1);
    expect(newCount(posts, '2026-12-15T10:00:00Z')).toBe(0);
  });

  it('only ever moves the marker forward', () => {
    markFeedSeen('2026-12-15T09:00:00Z');
    markFeedSeen('2026-12-14T09:00:00Z');
    expect(feedSeenAt()).toBe('2026-12-15T09:00:00Z');
  });
});

describe('the feed', () => {
  it('draws the caught-up line where the new posts end, with older ones carrying on below', async () => {
    const all = await api.feed(undefined, []);
    localStorage.setItem('nm.feedSeenAt', all[1]!.createdAt!); // the first post is new, the rest you have seen
    renderApp('/out-there');
    const line = await screen.findByRole('separator', { name: "You're all caught up" });
    expect(line).toHaveTextContent('That’s everything new. Older posts are below.');
    // exactly one post sits above the line
    const above = [...document.querySelectorAll('article')].filter((a) => a.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(above).toHaveLength(1);
    expect(texts().length).toBe(all.length);
    expect(screen.getByText('That’s everything.')).toBeInTheDocument();
    expect(screen.getByText('Go live a little. We’ll be here.')).toBeInTheDocument();
    // having looked, you are now caught up to the newest post
    await waitFor(() => expect(feedSeenAt()).toBe(all[0]!.createdAt));
  });

  it('says so at the top when nothing is new', async () => {
    localStorage.setItem('nm.feedSeenAt', '2999-01-01T00:00:00Z');
    renderApp('/out-there');
    expect(await screen.findByRole('separator', { name: "You're all caught up" })).toHaveTextContent('Nothing new since you last looked.');
  });

  it('shows no line on your first visit, when everything is new', async () => {
    renderApp('/out-there');
    await screen.findByText('That’s everything.');
    expect(screen.queryByRole('separator', { name: "You're all caught up" })).not.toBeInTheDocument();
  });

  it('loads older posts a page at a time', async () => {
    const page = Array.from({ length: FEED_PAGE }, (_, i) => i);
    const spy = vi.spyOn(api, 'feed');
    // a first page that is full, so there may be more; the second is short, so that's all
    const first = await api.feed(undefined, []);
    spy.mockImplementationOnce(async () => page.map((i) => ({ ...first[0]!, id: `n${i}`, text: `post ${i}` })));
    spy.mockImplementationOnce(async () => [{ ...first[0]!, id: 'older', text: 'the oldest one' }]);
    renderApp('/out-there');
    const more = await screen.findByRole('button', { name: 'Show older posts' });
    await userEvent.click(more);
    expect(await screen.findByText('the oldest one')).toBeInTheDocument();
    expect(spy).toHaveBeenLastCalledWith(undefined, [], `n${FEED_PAGE - 1}`);
    expect(screen.queryByRole('button', { name: 'Show older posts' })).not.toBeInTheDocument();
    expect(screen.getByText('That’s everything.')).toBeInTheDocument();
    spy.mockRestore();
  });
});
