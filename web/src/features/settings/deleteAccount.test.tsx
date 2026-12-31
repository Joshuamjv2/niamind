import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { API, apiError, authBody, signedInHandlers, signedOutHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { server } from '@/test/server';

const goes_at = '2027-01-07T09:00:00Z';

it('deletes your account after your password, and signs you out', async () => {
  let asked: unknown;
  server.use(
    http.get(`${API}/v1/me/delete`, () => HttpResponse.json([{ id: 'night-owls', title: 'Night owls' }])),
    http.post(`${API}/v1/me/delete`, async ({ request }) => {
      asked = await request.json();
      return (asked as { password: string }).password === 'right one'
        ? HttpResponse.json({ goes_at })
        : apiError(401, 'invalid_credentials', 'That is not your current password.');
    }),
    http.post(`${API}/v1/auth/logout`, () => new HttpResponse(null, { status: 204 })),
    ...signedInHandlers(),
  );
  renderApp('/settings');
  await userEvent.click(await screen.findByRole('button', { name: 'Delete account' }));
  const sheet = await screen.findByRole('dialog', { name: 'Delete your account?' });
  expect(await within(sheet).findByText('Night owls needs a keeper')).toBeInTheDocument();
  const go = within(sheet).getByRole('button', { name: 'Delete account' });
  expect(go).toBeDisabled();
  const password = within(sheet).getByLabelText('Password');
  await userEvent.type(password, 'wrong one');
  await userEvent.click(go);
  expect(await within(sheet).findByRole('alert')).toBeInTheDocument();
  await userEvent.clear(password);
  await userEvent.type(password, 'right one');
  await userEvent.click(go);
  expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
  expect(asked).toEqual({ password: 'right one' });
  expect(await screen.findByText('Your account goes on Thursday 7 January.')).toBeInTheDocument();
});

it('isn’t there for the team', async () => {
  server.use(...signedInHandlers({ is_staff: true }));
  renderApp('/settings');
  await screen.findByRole('heading', { name: 'Change password' });
  expect(screen.queryByRole('button', { name: 'Delete account' })).toBeNull();
});

it('signing in again lets you keep it', async () => {
  const sent: unknown[] = [];
  server.use(
    http.post(`${API}/v1/auth/login`, async ({ request }) => {
      const body = (await request.json()) as { keep?: boolean };
      sent.push(body.keep);
      return body.keep
        ? HttpResponse.json(authBody())
        : apiError(403, 'account_pending_deletion', 'This account is being deleted.', { goes_at });
    }),
    ...signedOutHandlers(),
  );
  renderApp('/auth/login');
  await userEvent.type(await screen.findByLabelText('Email'), 'quiet@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'right one');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  const sheet = await screen.findByRole('dialog', { name: 'Welcome back' });
  expect(within(sheet).getByText('Thursday 7 January')).toBeInTheDocument();
  await userEvent.click(within(sheet).getByRole('button', { name: 'Keep my account' }));
  await waitFor(() => expect(screen.queryByLabelText('Password')).toBeNull());
  expect(sent).toEqual([undefined, true]);
});
