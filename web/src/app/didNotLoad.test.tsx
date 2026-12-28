import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '@/data/api';
import { ApiError } from '@/data/http/errors';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { server } from '@/test/server';
import { askAgain, onReturn } from './queries';

const offline = new ApiError(0, 'network', 'No connection.');
let down = false;
/** No connection, until `down` is false again. */
function nothingLoads() {
  down = true;
  const all = api as unknown as Record<string, (...a: unknown[]) => unknown>;
  for (const k of Object.keys(all)) {
    const real = all[k];
    if (typeof real !== 'function') continue;
    vi.spyOn(all, k).mockImplementation((...a) => (down ? Promise.reject(offline) : real(...a)));
  }
}

describe('when a screen can’t load', () => {
  beforeEach(() => server.use(...signedInHandlers()));
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ['/'],
    ['/out-there'],
    ['/out-there?space=night'],
    ['/spaces'],
    ['/circle'],
    ['/profile'],
    ['/people/sam'],
    ['/updates'],
    ['/rooms/r1'],
    ['/posts/p1'],
    ['/letters/l1'],
    ['/space/money'],
  ])(
    '%s says so, with a way to ask again, and never that it’s gone or empty',
    async (path) => {
      nothingLoads();
      renderApp(path);
      expect((await screen.findAllByRole('button', { name: 'Try again' }, { timeout: 8000 })).length).toBeGreaterThan(
        0,
      );
      expect(document.body.textContent).not.toMatch(/any more|has closed|in all of them|land here|stopped working/);
    },
    15_000,
  );

  it('Out there comes back with one tap', async () => {
    nothingLoads();
    renderApp('/out-there?space=night');
    const again = await screen.findByRole('button', { name: 'Try again' }, { timeout: 8000 });
    down = false;
    await userEvent.click(again);
    expect(await screen.findByRole('heading', { name: 'Night owls' }, { timeout: 8000 })).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByRole('article').length).toBeGreaterThan(0));
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  }, 20_000);

  it('asks again by itself after a weak moment, not after a real answer', () => {
    expect([0, 1, 2, 3].map((n) => askAgain(n, offline))).toEqual([true, true, true, false]);
    expect(askAgain(0, new ApiError(503, 'server_error', ''))).toBe(true);
    expect(askAgain(0, new ApiError(404, 'not_found', ''))).toBe(false);
    expect(onReturn({ state: { status: 'error' } } as never)).toBe('always');
    expect(onReturn({ state: { status: 'success' } } as never)).toBe(false);
  });
});
