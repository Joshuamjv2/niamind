import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/server';
import { API, signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';

const at = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

it('lists where you’re signed in, and signs one out, then the rest', async () => {
  let list = [
    { id: 's1', name: 'Safari on iPhone', kind: 'phone', last_at: at(0), here: true },
    { id: 's2', name: 'Chrome on Windows', kind: 'computer', last_at: at(2), here: false },
    { id: 's3', name: 'Chrome on Android', kind: 'phone', last_at: at(300), here: false },
    { id: 's4', name: 'Edge on Windows', kind: 'computer', last_at: at(400), here: false },
  ];
  server.use(
    http.get(`${API}/v1/auth/sessions`, () => HttpResponse.json(list)),
    http.delete(`${API}/v1/auth/sessions/:id`, ({ params }) => {
      list = list.filter((s) => s.id !== params.id);
      return new HttpResponse(null, { status: 204 });
    }),
    http.post(`${API}/v1/auth/sessions/end-others`, () => {
      list = list.filter((s) => s.here);
      return new HttpResponse(null, { status: 204 });
    }),
    ...signedInHandlers(),
  );
  renderApp('/settings');
  await userEvent.click(await screen.findByRole('button', { name: /4 devices.*This one, and 3 more/ }));
  const sheet = await screen.findByRole('dialog', { name: 'Where you’re signed in' });
  expect(within(sheet).getByText('2 h ago')).toBeInTheDocument();
  await userEvent.click(within(sheet).getByRole('button', { name: 'Sign out Chrome on Windows' }));
  expect(await screen.findByText('Signed out of Chrome on Windows.')).toBeInTheDocument();
  await waitFor(() => expect(within(sheet).queryByText('Chrome on Windows')).toBeNull());
  await userEvent.click(within(sheet).getByRole('button', { name: 'Sign out everywhere else' }));
  await waitFor(() => expect(within(sheet).getAllByRole('listitem')).toHaveLength(1));
});
