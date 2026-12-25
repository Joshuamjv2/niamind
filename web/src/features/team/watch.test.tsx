import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { forgetTold, tellTeam } from '@/app/crash';
import { ApiError } from '@/data/http/errors';
import { server } from '@/test/server';
import { API, signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';

const now = () => new Date().toISOString();
const PROBLEM = {
  id: 'p1',
  source: 'server',
  title: 'Photos can’t be prepared',
  place: 'Adding a photo',
  detail: 'app/media/service.py:240 process_media',
  times: 14,
  last_at: now(),
};

it('shows what broke, takes it off when fixed, and what the team did by day', async () => {
  let todo = [PROBLEM];
  const pages: (string | null)[] = [];
  server.use(
    ...signedInHandlers({ is_staff: true }),
    http.get(`${API}/v1/admin/problems`, () =>
      HttpResponse.json({
        to_look_at: todo,
        fixed: todo.length ? [] : [{ id: 'p1', title: PROBLEM.title, by: 'Josh', at: now() }],
      }),
    ),
    http.post(`${API}/v1/admin/problems/p1/fixed`, () => {
      todo = [];
      return new HttpResponse(null, { status: 204 });
    }),
    http.get(`${API}/v1/admin/log`, ({ request }) => {
      const before = new URL(request.url).searchParams.get('before');
      pages.push(before);
      return HttpResponse.json(
        before
          ? {
              actions: [
                { id: 'a1', by: 'Sam', did: 'deleted the space Cold tea', place: '', at: '2026-01-05T09:00:00Z' },
              ],
              more: false,
            }
          : {
              actions: [{ id: 'a2', by: 'Sam', did: 'removed a post by Kito', place: 'Night owls', at: now() }],
              more: true,
            },
      );
    }),
    http.get(`${API}/v1/admin/*`, () => HttpResponse.json([])),
  );
  const user = userEvent.setup();
  renderApp('/team');
  await user.click(await screen.findByRole('link', { name: /Problems.*Photos can’t be prepared.*1/ }));
  await screen.findByRole('heading', { name: 'Problems' });
  const box = await screen.findByRole('main');
  expect(within(box).getByText('Server · Adding a photo')).toBeInTheDocument();
  expect(within(box).getByText(/14 times/)).toBeInTheDocument();
  await user.click(within(box).getByRole('button', { name: /^Fixed/ }));
  expect(await within(box).findByText('Nothing to look at.')).toBeInTheDocument();
  expect(within(box).getByText(/Fixed by Josh/)).toBeInTheDocument();
  await user.click(screen.getByRole('link', { name: 'Back to the team page' }));

  await user.click(await screen.findByRole('button', { name: 'More' }));
  await user.click(await screen.findByRole('link', { name: /What the team did.*Sam removed a post by Kito/ }));
  await screen.findByRole('heading', { name: 'What the team did' });
  const log = await screen.findByRole('main');
  expect(await within(log).findByText('Today')).toBeInTheDocument();
  await user.click(within(log).getByRole('button', { name: 'Earlier' }));
  expect(await within(log).findByText(/deleted the space Cold tea/)).toBeInTheDocument();
  expect(pages).toContain('a2');
});

it('tells the team about a crash once, without anything in quotes, and not about everyday failures', async () => {
  forgetTold();
  const sent: Record<string, unknown>[] = [];
  server.use(
    http.post(`${API}/v1/problems`, async ({ request }) => {
      sent.push((await request.json()) as Record<string, unknown>);
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const e = new SyntaxError('Unexpected token, "dear diary" is not valid JSON');
  tellTeam(e, true, '/_app/journal');
  tellTeam(e, true, '/_app/journal');
  tellTeam(new ApiError(500, 'server_error', 'x'), true, '/_app/');
  tellTeam(new TypeError('Failed to fetch dynamically imported module: x'), true, '/_app/');
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).toMatchObject({
    crashed: true,
    screen: '/_app/journal',
    error: 'SyntaxError',
    message: 'Unexpected token, … is not valid JSON',
  });
});

it('keeps the rest of the app when a screen breaks, and tries again', async () => {
  forgetTold();
  let told = 0;
  let broken = true;
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  server.use(
    ...signedInHandlers({ is_staff: true }),
    http.post(`${API}/v1/problems`, () => {
      told += 1;
      return new HttpResponse(null, { status: 204 });
    }),
    // an answer the screen can't draw
    http.get(`${API}/v1/admin/problems`, () =>
      HttpResponse.json(broken ? { fixed: [] } : { to_look_at: [], fixed: [] }),
    ),
    http.get(`${API}/v1/admin/log`, () => HttpResponse.json({ actions: [], more: false })),
    http.get(`${API}/v1/admin/*`, () => HttpResponse.json([])),
  );
  const { queryClient } = renderApp('/team');
  expect(await screen.findByText('This page stopped working.')).toBeInTheDocument();
  expect(screen.getAllByRole('link', { name: /Updates/ })).not.toHaveLength(0);
  await waitFor(() => expect(told).toBe(1));
  broken = false;
  queryClient.clear();
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('heading', { name: 'Niamind team' })).toBeInTheDocument();
  quiet.mockRestore();
});
