import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { api } from '@/data/http/client';
import { API, apiError, authBody, signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { server } from '@/test/server';

const me = authBody().user;

function setup() {
  const seen: string[] = [];
  let confirmed = false;
  let email = me.email;
  server.use(
    ...signedInHandlers({ email_verified: false }),
    http.post(`${API}/v1/letter-links/l1/email`, async ({ request }) => {
      if (!confirmed) return apiError(403, 'confirm_email', 'Confirm your email first.');
      seen.push(`posted ${JSON.stringify(await request.json())}`);
      return HttpResponse.json({ id: 'p1' }, { status: 201 });
    }),
    http.post(`${API}/v1/auth/email/send-code`, ({ request }) => {
      seen.push(new URL(request.url).search ? 'code if needed' : 'code again');
      return HttpResponse.json({ message: 'sent' }, { status: 202 });
    }),
    http.post(`${API}/v1/auth/email/correct`, async ({ request }) => {
      email = ((await request.json()) as { email: string }).email;
      if (email === 'taken@example.com') return apiError(409, 'email_taken');
      return HttpResponse.json({ ...me, email, email_verified: false });
    }),
    http.post(`${API}/v1/auth/email/verify`, async ({ request }) => {
      if (((await request.json()) as { code: string }).code !== '482913') return apiError(400, 'code_invalid');
      confirmed = true;
      return HttpResponse.json({ ...me, email, email_verified: true });
    }),
  );
  return seen;
}
const post = () => api('/v1/letter-links/l1/email', { method: 'POST', body: { text: 'hi' } });
const sheet = async (name: string) => within(await screen.findByRole('dialog', { name }));

it('asks for the 6 digits, and then the letter is emailed by itself', async () => {
  const seen = setup();
  renderApp('/');
  await screen.findByRole('main');
  const sent = post();
  let box = await sheet('Confirm your email first');
  expect(box.getByText(me.email)).toBeInTheDocument();
  const digits = () => box.getByLabelText('The 6 digits from the email');
  await userEvent.type(digits(), '111111');
  await userEvent.click(box.getByRole('button', { name: 'Confirm and send' }));
  expect(await box.findByRole('alert')).toHaveTextContent('That code did not work');

  // a mistyped address can be put right
  await userEvent.click(box.getByRole('button', { name: 'Wrong email?' }));
  box = await sheet('Your email');
  const address = box.getByLabelText('Email');
  await userEvent.clear(address);
  await userEvent.type(address, 'taken@example.com');
  await userEvent.click(box.getByRole('button', { name: 'Send the digits here' }));
  expect(await box.findByText(/already has an account/)).toBeInTheDocument();
  await userEvent.clear(address);
  await userEvent.type(address, 'right@example.com');
  await userEvent.click(box.getByRole('button', { name: 'Send the digits here' }));
  box = await sheet('Confirm your email first');
  expect(box.getByText('right@example.com')).toBeInTheDocument();

  await userEvent.type(digits(), '482913');
  await userEvent.click(box.getByRole('button', { name: 'Confirm and send' }));
  await expect(sent).resolves.toEqual({ id: 'p1' });
  expect(seen).toEqual(['code if needed', 'code if needed', 'posted {"text":"hi"}']);
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Confirm your email first' })).toBeNull());
});

it('closing it sends nothing', async () => {
  const seen = setup();
  renderApp('/');
  await screen.findByRole('main');
  const sent = post().catch((e: { code: string }) => e.code);
  const box = await sheet('Confirm your email first');
  await userEvent.click(box.getByRole('button', { name: 'Close' }));
  expect(await sent).toBe('confirm_email');
  expect(seen).toEqual(['code if needed']);
});

it('reminds on Home, and can wait a week', async () => {
  setup();
  const first = renderApp('/');
  const row = within(await screen.findByRole('region', { name: 'Your email' }));
  await userEvent.click(row.getByRole('button', { name: 'Confirm' }));
  await sheet('Confirm your email');
  await userEvent.keyboard('{Escape}');
  await userEvent.click(screen.getByRole('button', { name: 'Later' }));
  expect(screen.queryByRole('region', { name: 'Your email' })).toBeNull();
  first.unmount();
  renderApp('/');
  await screen.findByRole('heading', { name: 'Home' });
  expect(screen.queryByRole('region', { name: 'Your email' })).toBeNull();
});
