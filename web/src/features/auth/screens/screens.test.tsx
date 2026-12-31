import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/server';
import { API, apiError, authBody, signedInHandlers, signedOutHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';

const ok204 = () => new HttpResponse(null, { status: 204 });

describe('route guards', () => {
  it('sends a signed-out visitor to the sign-in screen, remembering where they were going', async () => {
    server.use(...signedOutHandlers());
    const { router } = renderApp('/circle');
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(router.state.location.search).toMatchObject({ next: '/circle' });
  });

  it('lets a signed-in person into the app', async () => {
    server.use(...signedInHandlers());
    renderApp('/');
    // the phone bar and the side rail both have a Settings link; CSS shows one of them
    expect((await screen.findAllByRole('link', { name: 'Settings' })).length).toBeGreaterThan(0);
  });

  it('keeps signed-in people out of the sign-in screens', async () => {
    server.use(...signedInHandlers());
    const { router } = renderApp('/auth/login');
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
  });

  it('shows "can\'t reach Niamind" with a retry when the server is down at start', async () => {
    server.use(http.post(`${API}/v1/auth/refresh`, () => new HttpResponse(null, { status: 503 })));
    renderApp('/');
    expect(await screen.findByRole('heading', { name: /can't reach niamind/i })).toBeInTheDocument();
    server.use(...signedInHandlers());
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    // the phone bar and the side rail both have a Settings link; CSS shows one of them
    expect((await screen.findAllByRole('link', { name: 'Settings' })).length).toBeGreaterThan(0);
  });
});

describe('sign in', () => {
  it('signs in and returns to where the person was going', async () => {
    server.use(...signedOutHandlers());
    let sent: unknown;
    server.use(
      http.post(
        `${API}/v1/auth/login`,
        async ({ request }) => ((sent = await request.json()), HttpResponse.json(authBody())),
      ),
    );
    const { router } = renderApp('/auth/login?next=%2Fcircle');
    await userEvent.type(await screen.findByLabelText('Email'), ' quiet@example.com ');
    await userEvent.type(screen.getByLabelText('Password'), 'a long passphrase');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/circle'));
    expect(sent).toMatchObject({ email: 'quiet@example.com', password: 'a long passphrase' });
  });

  it('ignores a next address that leads off the site', async () => {
    server.use(
      ...signedOutHandlers(),
      http.post(`${API}/v1/auth/login`, () => HttpResponse.json(authBody())),
    );
    const { router } = renderApp('/auth/login?next=%2F%2Fevil.com');
    await userEvent.type(await screen.findByLabelText('Email'), 'a@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
  });

  it('shows a calm message for wrong details and keeps what was typed', async () => {
    server.use(
      ...signedOutHandlers(),
      http.post(`${API}/v1/auth/login`, () => apiError(401, 'invalid_credentials')),
    );
    renderApp('/auth/login');
    await userEvent.type(await screen.findByLabelText('Email'), 'a@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/did not match/i);
    expect(screen.getByLabelText('Email')).toHaveValue('a@example.com');
  });

  it('tells people to wait when they are rate limited', async () => {
    server.use(
      ...signedOutHandlers(),
      http.post(`${API}/v1/auth/login`, () => apiError(429, 'rate_limited', 'x', { retry_after: 600 })),
    );
    renderApp('/auth/login');
    await userEvent.type(await screen.findByLabelText('Email'), 'a@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/10 minutes/);
  });

  it('shows Google and Apple buttons only for providers the server offers', async () => {
    server.use(
      http.post(`${API}/v1/auth/refresh`, () => apiError(401, 'unauthenticated')),
      http.get(`${API}/v1/auth/oauth/providers`, () => HttpResponse.json([{ id: 'google', name: 'Google' }])),
    );
    renderApp('/auth/login?next=%2Fcircle');
    const link = await screen.findByRole('link', { name: 'Continue with Google' });
    expect(link).toHaveAttribute('href', `${API}/v1/auth/oauth/google/start?return_to=%2Fcircle`);
    expect(screen.queryByRole('link', { name: /apple/i })).toBeNull();
  });
});

describe('sign up', () => {
  async function fill(user: ReturnType<typeof userEvent.setup>) {
    await user.type(await screen.findByLabelText('Handle'), 'quiet_fox');
    await user.type(screen.getByLabelText('Email'), 'quiet@example.com');
    await user.type(screen.getByLabelText('Password'), 'a long passphrase');
  }

  it('needs the 18+ and terms boxes before it can be sent', async () => {
    server.use(
      ...signedOutHandlers(),
      http.get(`${API}/v1/handles/check`, () =>
        HttpResponse.json({ handle: 'quiet_fox', available: true, reason: null }),
      ),
    );
    const user = userEvent.setup();
    renderApp('/auth/signup');
    await fill(user);
    const button = screen.getByRole('button', { name: 'Create account' });
    expect(button).toBeDisabled();
    await user.click(screen.getByLabelText('I am 18 or older.'));
    expect(button).toBeDisabled();
    await user.click(screen.getByLabelText(/I agree to the Terms/));
    expect(button).toBeEnabled();
  });

  it('creates the account and goes in', async () => {
    let sent: Record<string, unknown> = {};
    server.use(
      ...signedOutHandlers(),
      http.get(`${API}/v1/handles/check`, () =>
        HttpResponse.json({ handle: 'quiet_fox', available: true, reason: null }),
      ),
      http.post(
        `${API}/v1/auth/signup`,
        async ({ request }) => (
          (sent = (await request.json()) as Record<string, unknown>),
          HttpResponse.json(authBody(), { status: 201 })
        ),
      ),
    );
    const user = userEvent.setup();
    const { router } = renderApp('/auth/signup');
    await fill(user);
    expect(await screen.findByText('Nice, that one is free.')).toBeInTheDocument();
    await user.click(screen.getByLabelText('I am 18 or older.'));
    await user.click(screen.getByLabelText(/I agree to the Terms/));
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/welcome'));
    expect(sent).toMatchObject({ email: 'quiet@example.com', handle: 'quiet_fox', adult_18: true });
  });

  it("shows the server's per-field messages next to the right fields", async () => {
    server.use(
      ...signedOutHandlers(),
      http.get(`${API}/v1/handles/check`, () =>
        HttpResponse.json({ handle: 'quiet_fox', available: true, reason: null }),
      ),
      http.post(`${API}/v1/auth/signup`, () =>
        apiError(422, 'validation_error', 'x', {
          fields: [{ field: 'password', message: 'Please pick a longer password.' }],
        }),
      ),
    );
    const user = userEvent.setup();
    renderApp('/auth/signup');
    await fill(user);
    await user.click(screen.getByLabelText('I am 18 or older.'));
    await user.click(screen.getByLabelText(/I agree to the Terms/));
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('Please pick a longer password.')).toBeInTheDocument();
  });

  it('says so when the email already has an account', async () => {
    server.use(
      ...signedOutHandlers(),
      http.get(`${API}/v1/handles/check`, () =>
        HttpResponse.json({ handle: 'quiet_fox', available: true, reason: null }),
      ),
      http.post(`${API}/v1/auth/signup`, () => apiError(409, 'email_taken')),
    );
    const user = userEvent.setup();
    renderApp('/auth/signup');
    await fill(user);
    await user.click(screen.getByLabelText('I am 18 or older.'));
    await user.click(screen.getByLabelText(/I agree to the Terms/));
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText(/already has an account/i)).toBeInTheDocument();
  });

  it('warns about a handle that is taken or badly shaped', async () => {
    server.use(
      ...signedOutHandlers(),
      http.get(`${API}/v1/handles/check`, () =>
        HttpResponse.json({ handle: 'taken_one', available: false, reason: 'That handle is taken.' }),
      ),
    );
    const user = userEvent.setup();
    renderApp('/auth/signup');
    await user.type(await screen.findByLabelText('Handle'), 'no spaces!');
    expect(await screen.findByText('Use 3 to 20 letters, numbers or underscores.')).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Handle'));
    await user.type(screen.getByLabelText('Handle'), 'taken_one');
    expect(await screen.findByText('That handle is taken.')).toBeInTheDocument();
  });
});

describe('forgot password', () => {
  it('asks for a code, then sets the new password and goes to sign in', async () => {
    let reset: unknown;
    server.use(
      ...signedOutHandlers(),
      http.post(`${API}/v1/auth/password/forgot`, () => HttpResponse.json({ message: 'ok' }, { status: 202 })),
      http.post(`${API}/v1/auth/password/reset`, async ({ request }) => ((reset = await request.json()), ok204())),
    );
    const user = userEvent.setup();
    const { router } = renderApp('/auth/forgot');
    await user.type(await screen.findByLabelText('Email'), 'a@example.com');
    await user.click(screen.getByRole('button', { name: 'Send the code' }));
    await user.type(await screen.findByLabelText('6-digit code'), '12a3456');
    expect(screen.getByLabelText('6-digit code')).toHaveValue('123456'); // only digits
    await user.type(screen.getByLabelText('New password'), 'a brand new passphrase');
    await user.click(screen.getByRole('button', { name: 'Set new password' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/auth/login'));
    expect(reset).toEqual({ email: 'a@example.com', code: '123456', new_password: 'a brand new passphrase' });
  });

  it('shows a wrong code plainly', async () => {
    server.use(
      ...signedOutHandlers(),
      http.post(`${API}/v1/auth/password/forgot`, () => HttpResponse.json({ message: 'ok' }, { status: 202 })),
      http.post(`${API}/v1/auth/password/reset`, () => apiError(400, 'code_invalid')),
    );
    const user = userEvent.setup();
    renderApp('/auth/forgot');
    await user.type(await screen.findByLabelText('Email'), 'a@example.com');
    await user.click(screen.getByRole('button', { name: 'Send the code' }));
    await user.type(await screen.findByLabelText('6-digit code'), '123456');
    await user.type(screen.getByLabelText('New password'), 'x');
    await user.click(screen.getByRole('button', { name: 'Set new password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/code did not work/i);
  });
});

describe('Google / Apple return', () => {
  it('explains a failed sign-in in plain words', async () => {
    server.use(...signedOutHandlers());
    renderApp('/auth/callback?status=error&code=oauth_email_unverified');
    expect(await screen.findByRole('alert')).toHaveTextContent(/has not confirmed that email/i);
  });

  it('turns the new cookie into a session and goes where the person was heading', async () => {
    server.use(...signedInHandlers());
    const { router } = renderApp('/auth/callback?status=ok&return_to=%2Fcircle');
    await waitFor(() => expect(router.state.location.pathname).toBe('/circle'));
  });

  it('new people go on to choose a handle, and finish', async () => {
    let sent: unknown;
    server.use(
      ...signedOutHandlers(),
      http.get(`${API}/v1/auth/oauth/pending`, () => HttpResponse.json({ provider: 'google', email: 'g@example.com' })),
      http.get(`${API}/v1/handles/check`, () =>
        HttpResponse.json({ handle: 'g_person', available: true, reason: null }),
      ),
      http.post(
        `${API}/v1/auth/oauth/complete`,
        async ({ request }) => ((sent = await request.json()), HttpResponse.json(authBody(), { status: 201 })),
      ),
    );
    const user = userEvent.setup();
    const { router } = renderApp('/auth/callback?status=signup');
    await waitFor(() => expect(router.state.location.pathname).toBe('/auth/finish'));
    expect(await screen.findByText(/joining with Google as g@example.com/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Handle'), 'g_person');
    await user.click(screen.getByLabelText('I am 18 or older.'));
    await user.click(screen.getByLabelText(/I agree to the Terms/));
    await user.click(screen.getByRole('button', { name: 'Create my account' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/welcome'));
    expect(sent).toMatchObject({ handle: 'g_person', adult_18: true });
  });

  it('says the window closed when the pending sign-up has expired', async () => {
    server.use(
      ...signedOutHandlers(),
      http.get(`${API}/v1/auth/oauth/pending`, () => apiError(400, 'oauth_state')),
    );
    renderApp('/auth/finish');
    expect(await screen.findByRole('heading', { name: /took too long/i }, { timeout: 4000 })).toBeInTheDocument();
  });
});

describe('settings', () => {
  it('signs the person out and shows the sign-in screen', async () => {
    server.use(...signedInHandlers(), http.post(`${API}/v1/auth/logout`, ok204));
    const user = userEvent.setup();
    const { router, queryClient } = renderApp('/settings');
    queryClient.setQueryData(['private', 'thing'], { secret: 1 });
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/auth/login'));
    expect(queryClient.getQueryData(['private', 'thing'])).toBeUndefined(); // nothing of theirs stays in memory
  });

  it('does not wipe the cache just because a first-time visitor is signed out', async () => {
    server.use(...signedOutHandlers());
    const { queryClient } = renderApp('/auth/login');
    queryClient.setQueryData(['kept'], 1);
    await screen.findByRole('heading', { name: 'Welcome back' });
    expect(queryClient.getQueryData(['kept'])).toBe(1);
  });

  it('offers to confirm an unconfirmed email', async () => {
    server.use(
      ...signedInHandlers({ email_verified: false }),
      http.post(`${API}/v1/auth/email/send-code`, () => HttpResponse.json({ message: 'sent' })),
      http.post(`${API}/v1/auth/email/verify`, () => HttpResponse.json({ ...authBody().user, email_verified: true })),
    );
    const user = userEvent.setup();
    renderApp('/settings');
    await user.click(await screen.findByRole('button', { name: 'Confirm your email' }));
    await user.type(await screen.findByLabelText('The 6 digits from the email'), '123456');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByRole('img', { name: 'Email confirmed' })).toBeInTheDocument();
  });

  it('lets someone disconnect Google only while another way in remains', async () => {
    server.use(
      http.get(`${API}/v1/auth/oauth/providers`, () => HttpResponse.json([{ id: 'google', name: 'Google' }])), // first: the earliest match wins
      http.get(`${API}/v1/me/identities`, () =>
        HttpResponse.json({
          has_password: false,
          identities: [{ provider: 'google', email: 'g@example.com', linked_at: '2026-12-01T00:00:00Z' }],
        }),
      ),
      ...signedInHandlers(),
    );
    renderApp('/settings?part=password');
    const button = await screen.findByRole('button', { name: 'Disconnect' });
    expect(button).toBeDisabled();
  });
});
