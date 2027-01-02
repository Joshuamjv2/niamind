import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { env } from '@/lib/env';
import { API, apiError, authBody } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { server } from '@/test/server';

type Opts = Record<string, (x?: string) => void>;
let widget: Opts;
const reset = vi.fn();

beforeEach(() => {
  env.turnstileSiteKey = 'site';
  reset.mockClear();
  window.turnstile = {
    render: (_el, o) => ((widget = o as Opts), 'w1'),
    reset,
    remove: vi.fn(),
  };
});
afterEach(() => {
  env.turnstileSiteKey = '';
  delete window.turnstile;
});

async function fillIn(answers: (token: unknown) => Response) {
  const sent: unknown[] = [];
  server.use(
    http.post(`${API}/v1/auth/refresh`, () => apiError(401, 'unauthenticated')),
    http.get(`${API}/v1/auth/handles/:h`, () => HttpResponse.json({ available: true, reason: null })),
    http.post(`${API}/v1/auth/signup`, async ({ request }) => {
      const t = ((await request.json()) as { turnstile_token?: string }).turnstile_token;
      sent.push(t);
      return answers(t);
    }),
  );
  renderApp('/auth/signup');
  await userEvent.type(await screen.findByLabelText('Handle'), 'quiet_fox');
  await userEvent.type(screen.getByLabelText('Email'), 'fox@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'a kettle and a cat');
  for (const c of screen.getAllByRole('checkbox')) await userEvent.click(c);
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
  return sent;
}

it('being quicker than the check just waits for it, and a used-up answer is asked for again', async () => {
  const sent = await fillIn((t) =>
    t === 'new' ? HttpResponse.json(authBody(), { status: 201 }) : apiError(400, 'bot_check_failed'),
  );
  expect(screen.getByRole('button', { name: 'Creating…' })).toBeDisabled();
  expect(sent).toEqual([]);
  act(() => widget.callback!('old'));
  await vi.waitFor(() => expect(reset).toHaveBeenCalled());
  expect(screen.queryByRole('alert')).toBeNull();
  act(() => widget.callback!('new'));
  await vi.waitFor(() => expect(sent).toEqual(['old', 'new']));
});

it('says what to do when Cloudflare wants a tap, and when something blocks it', async () => {
  const sent = await fillIn(() => apiError(500, 'internal'));
  expect(screen.queryByText(/tick this box/)).toBeNull();
  act(() => widget['before-interactive-callback']!());
  expect(screen.getByText(/tick this box/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Tick the box above' })).toBeDisabled();
  act(() => widget['after-interactive-callback']!());
  act(() => widget['unsupported-callback']!());
  expect(await screen.findByText(/Turn off any ad blocker/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Create account' })).toBeEnabled();
  expect(sent).toEqual([]);
});
