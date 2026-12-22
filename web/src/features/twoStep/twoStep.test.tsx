import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/server';
import { API, apiError, authBody, signedInHandlers, signedOutHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';

const P = `${API}/v1/auth/two-step`;
const CODES = Array.from({ length: 10 }, (_, i) => `abc${i + 2 > 9 ? 'k' : i + 2}-wxyz`);
const TEAM = [
  { name: 'Quiet Fox', handle: '@quiet_fox', you: true, two_step: true },
  { name: 'Sam', handle: '@sam', you: false, two_step: true },
  { name: 'Ruth', handle: '@ruth', you: false, two_step: false },
];

function team(state: { on: boolean; open: boolean }, calls: string[] = []) {
  const wrong = () => apiError(400, 'two_step_wrong', 'That code did not match. Try the newest one.');
  const code = async (r: Request) => (await r.json()) as { code?: string; trust?: boolean };
  return [
    http.get(P, () => HttpResponse.json({ ...state, codes_left: 7 })),
    ...signedInHandlers({ is_staff: true }),
    http.get(`${API}/v1/admin/team`, () => HttpResponse.json(TEAM)),
    http.get(`${API}/v1/admin/spaces`, () => HttpResponse.json([])),
    http.post(`${P}/start`, async ({ request }) => {
      calls.push(`start ${(await code(request)).code ?? ''}`.trim());
      return HttpResponse.json({ secret: 'ABCDEF', uri: 'otpauth://totp/Niamind', qr: ['101', '010', '101'] });
    }),
    http.post(`${P}/confirm`, async ({ request }) => {
      if ((await code(request)).code !== '482913') return wrong();
      const first = !state.on;
      state.on = state.open = true;
      return HttpResponse.json({ auth: authBody({}, { is_staff: true }), codes: first ? CODES : [] });
    }),
    http.post(`${P}/again`, async ({ request }) => {
      calls.push(`again ${JSON.stringify(await code(request))}`);
      state.open = true;
      return HttpResponse.json(authBody({}, { is_staff: true }));
    }),
    http.post(`${P}/codes`, () => HttpResponse.json({ codes: CODES })),
    http.post(`${API}/v1/admin/team/:handle/two-step/reset`, async ({ params, request }) => {
      calls.push(`reset ${String(params.handle)} ${(await code(request)).code}`);
      return new HttpResponse(null, { status: 204 });
    }),
  ];
}
const digits = () => screen.findByRole('textbox', { name: 'The 6 digits from your app' });

describe('two-step sign-in on the Team page', () => {
  it('is closed until it’s set up, and shows the backup codes before opening', async () => {
    server.use(...team({ on: false, open: false }));
    renderApp('/team/us');
    await userEvent.click(await screen.findByRole('button', { name: 'Set it up' }));
    expect(screen.queryByText('On the team')).toBeNull();
    expect(await screen.findByRole('img', { name: 'Square code to scan' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await userEvent.type(await digits(), '111111');
    await userEvent.click(screen.getByRole('button', { name: 'Turn it on' }));
    expect(await screen.findByText('That code did not match. Try the newest one.')).toBeInTheDocument();
    // pasted with a space, the way apps show it
    await userEvent.click(await digits());
    await userEvent.paste('482 913');
    await userEvent.click(screen.getByRole('button', { name: 'Turn it on' }));
    const list = await screen.findByRole('list', { name: 'Backup codes' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(10);
    expect(screen.queryByText('On the team')).toBeNull(); // not until they're saved
    await userEvent.click(screen.getByRole('button', { name: 'I’ve saved them' }));
    expect(await screen.findByText('On the team')).toBeInTheDocument();
  });

  it('after 30 days it asks again, or takes a backup code', async () => {
    const calls: string[] = [];
    server.use(...team({ on: true, open: false }, calls));
    renderApp('/team/us');
    await digits();
    await userEvent.click(screen.getByRole('button', { name: 'I lost my phone' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Backup code' }), 'abc2-wxyz');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Don’t ask here for 30 days' }));
    await userEvent.click(screen.getByRole('button', { name: 'Open the Team page' }));
    expect(await screen.findByText('On the team')).toBeInTheDocument();
    expect(calls).toEqual(['again {"code":"abc2-wxyz","trust":false}']);
  });

  it('shows who has it, and resets a teammate’s with your own code', async () => {
    const calls: string[] = [];
    server.use(...team({ on: true, open: true }, calls));
    renderApp('/team/us');
    expect(await screen.findByText('7 backup codes left')).toBeInTheDocument();
    expect(await screen.findAllByText('Two-step sign-in is on')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Reset two-step sign-in for Ruth' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Reset two-step sign-in for Sam' }));
    await userEvent.type(await digits(), '482913');
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(await screen.findByText('Reset. We emailed Sam.')).toBeInTheDocument();
    expect(calls).toEqual(['reset sam 482913']);
  });

  it('moves to a new phone with a code from the old one', async () => {
    const calls: string[] = [];
    server.use(...team({ on: true, open: true }, calls));
    renderApp('/team/us');
    await userEvent.click(await screen.findByRole('button', { name: 'Move to a new phone' }));
    const sheet = await screen.findByRole('dialog', { name: 'Move to a new phone' });
    await userEvent.type(within(sheet).getByRole('textbox', { name: /6 digits/ }), '123456');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Next' }));
    await within(sheet).findByRole('img', { name: 'Square code to scan' });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Next' }));
    await userEvent.type(within(sheet).getByRole('textbox', { name: /6 digits/ }), '482913');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Use this phone' }));
    expect(await screen.findByText('Done. Your codes come from this phone now.')).toBeInTheDocument();
    expect(calls).toEqual(['start 123456']);
  });
});

describe('signing in with two steps', () => {
  const signIn = (answer: () => Response) => [
    ...signedOutHandlers(),
    http.post(`${API}/v1/auth/login`, () => HttpResponse.json({ two_step: true })),
    http.post(`${P}/sign-in`, answer),
  ];
  it('the password, then the 6 digits, then where you were going', async () => {
    server.use(...signIn(() => HttpResponse.json(authBody())));
    const { router } = renderApp('/auth/login?next=%2Fcircle');
    await userEvent.type(await screen.findByLabelText('Email'), 'a@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'a long passphrase');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await userEvent.type(await digits(), '482913');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/circle'));
  });
  it('comes back from Google to the same screen; too late means starting again', async () => {
    server.use(...signIn(() => apiError(400, 'two_step_start_over')));
    renderApp('/auth/callback?status=code&return_to=%2Fteam');
    await userEvent.type(await digits(), '482913');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('link', { name: 'Sign in again' })).toHaveAttribute(
      'href',
      '/auth/login?next=%2Fteam',
    );
  });
});
