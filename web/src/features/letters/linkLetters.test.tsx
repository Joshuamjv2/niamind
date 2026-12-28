import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '@/data/api';
import { letterLinks, resetMockLinks } from '@/data/api/letterLinks';
import { ApiError } from '@/data/http/errors';
import { API, apiError, signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { server } from '@/test/server';
import { http } from 'msw';
import { pendingLetter, rememberLetter } from './pendingLetter';

const signedOut = () => server.use(http.post(`${API}/v1/auth/refresh`, () => apiError(401, 'invalid_token')));
beforeEach(() => {
  resetMockLinks();
  localStorage.clear();
});

describe('a letter to someone not on Niamind', () => {
  it('is written to a name, sealed, then shared, emailed once, or taken back', async () => {
    server.use(...signedInHandlers());
    const user = userEvent.setup();
    renderApp('/letters/new');
    await user.click(await screen.findByRole('button', { name: 'Someone not on Niamind' }));
    await user.type(screen.getByRole('textbox', { name: 'Their first name' }), 'Jackson');
    await user.type(screen.getByRole('textbox', { name: 'Your letter' }), 'Hello you');
    await user.click(screen.getByRole('button', { name: 'See it before sealing' }));
    await user.click(await screen.findByRole('button', { name: 'Seal it' }));
    expect(await screen.findByRole('heading', { name: 'Sealed for Jackson' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Share the link' })).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: 'Jackson’s email' }), 'j@example.com');
    await user.click(screen.getByRole('button', { name: 'Email it' }));
    expect(await screen.findByText('Emailed')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    // still there from the circle, until it's taken back
    await user.click(await screen.findByRole('button', { name: /Sealed for Jackson/ }));
    const sheet = await screen.findByRole('dialog', { name: 'Sealed for Jackson' });
    await user.click(within(sheet).getByRole('button', { name: 'Take it back' }));
    await user.click(within(sheet).getByRole('button', { name: 'Yes, take it back' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: /Sealed for Jackson/ })).toBeNull());
  }, 20_000);
});

describe('opening one from a link', () => {
  it('needs no account; joining remembers it', async () => {
    signedOut();
    const { router } = renderApp('/letter/demo1');
    expect(await screen.findByRole('heading', { name: 'A letter from Amara' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Join and write back' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/auth/signup'));
    expect(pendingLetter()).toBe('demo1');
  });

  it('after signing up: straight to the reply, which waits for their yes', async () => {
    server.use(...signedInHandlers());
    rememberLetter('demo1');
    const amara = (await api.circle()).friends.find((f) => f.id === 'amara') ?? (await api.personCard('amara'))!.person;
    vi.spyOn(api, 'circle').mockResolvedValue({ friends: [], requests: [], asked: [amara], writeBack: ['amara'] });
    vi.spyOn(api, 'sendLetter').mockResolvedValue({ id: 'x', held: true });
    const { router } = renderApp('/');
    await waitFor(() => expect(router.state.location.pathname).toBe('/letters/new'));
    expect(pendingLetter()).toBeNull();
    expect(await screen.findByRole('button', { name: 'Amara', pressed: true })).toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: 'Your letter' }), 'Hello Amara');
    await userEvent.click(screen.getByRole('button', { name: 'See it before sealing' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Seal and send' }));
    expect(await screen.findByText(/once Amara says it’s you/)).toBeInTheDocument();
  }, 20_000);

  it('one that ended says so kindly', async () => {
    signedOut();
    vi.spyOn(letterLinks, 'open').mockRejectedValue(new ApiError(404, 'not_found', ''));
    renderApp('/letter/gone1');
    expect(await screen.findByText('This letter isn’t here any more')).toBeInTheDocument();
  });

  it('can be reported without an account', async () => {
    signedOut();
    const told = vi.spyOn(letterLinks, 'report');
    renderApp('/letter/demo1');
    await userEvent.click(await screen.findByRole('button', { name: 'Report this letter' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Unkind or bullying' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(told).toHaveBeenCalledWith('demo1', 'unkind', ''));
  });
});
