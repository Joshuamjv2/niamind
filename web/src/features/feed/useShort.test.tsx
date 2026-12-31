import { screen, waitFor, within } from '@testing-library/react';
import { server } from '@/test/server';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { api } from '@/data/api';
import { press } from '@/test/press';

beforeEach(() => server.use(...signedInHandlers()));
afterEach(() => vi.restoreAllMocks());

it('a long post shows its start, and Read more goes to its page, where it is all there', async () => {
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(900);
  renderApp('/out-there');
  const first = (await screen.findAllByRole('link', { name: 'Read more' }))[0]!;
  const card = first.closest('article')!;
  expect(card.querySelector('.line-clamp-6')).not.toBeNull();
  await press(() => within(card).getByRole('link', { name: 'Read more' }));
  expect(await screen.findByRole('button', { name: 'Next post' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Read more' })).toBeNull();
});

it('a short post has nothing more to read', async () => {
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(60);
  renderApp('/out-there');
  const [p] = await api.feed(undefined, []);
  expect(p).toBeDefined();
  await screen.findAllByRole('article');
  expect(screen.queryByRole('link', { name: 'Read more' })).toBeNull();
});

it('the comment button goes past a long post to its comments', async () => {
  const to = vi.fn<(this: Element) => void>();
  Element.prototype.scrollIntoView = function () {
    to.call(this);
  };
  renderApp('/out-there');
  const card = (await screen.findAllByRole('article'))[0]!;
  await press(() => within(card).getByRole('button', { name: /^Comments/ }));
  await screen.findByRole('button', { name: 'Next post' });
  await waitFor(() => expect(to.mock.contexts.some((el) => (el as Element).id === 'comments')).toBe(true));
});

it('shows four of many photos in the feed, and the last goes to the rest', async () => {
  const [p] = await api.feed(undefined, []);
  const photo = (n: number) => ({
    id: `p${n}`,
    kind: 'photo',
    status: 'ready',
    alt_text: null,
    width: 1000,
    height: 800,
    placeholder: null,
    variants: [{ width: 1000, height: 800, url: `/p${n}.webp` }],
    failure_code: null,
  });
  const many = { ...p, photos: Array.from({ length: 10 }, (_, n) => photo(n)) };
  vi.spyOn(api, 'feed').mockResolvedValue([many] as Awaited<ReturnType<typeof api.feed>>);
  renderApp('/out-there');
  const rest = await screen.findByRole('link', { name: 'See all 10 photos' });
  expect(rest).toHaveTextContent('+6');
  expect(screen.getAllByRole('button', { name: /^Open photo/ })).toHaveLength(3);
});
