import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/server';
import { signedInHandlers, signedOutHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { api } from '@/data/api';
import { pendingJoin, rememberJoin } from './pendingJoin';

describe('a space’s public page link', () => {
  it('signed out: off to sign up, and the space is remembered', async () => {
    server.use(...signedOutHandlers());
    const { router } = renderApp('/join/money');
    await waitFor(() => expect(router.state.location.pathname).toBe('/auth/signup'));
    expect(pendingJoin()).toBe('money');
  });

  it('signed in: shows the space and joins it, counted as from its page', async () => {
    server.use(...signedInHandlers());
    const join = vi.spyOn(api, 'joinSpace');
    const user = userEvent.setup();
    const { router } = renderApp('/join/money');
    expect(await screen.findByRole('heading', { level: 1, name: 'Money worries' })).toBeInTheDocument();
    expect(screen.getByText('Talking about money without shame.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Join' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/out-there'));
    expect(router.state.location.search).toEqual({ space: 'money' });
    expect(join).toHaveBeenCalledWith('money', false, 'page');
  });

  it('a forming space puts you on the waiting list', async () => {
    server.use(...signedInHandlers());
    const user = userEvent.setup();
    const { router } = renderApp('/space/morning');
    await user.click(await screen.findByRole('button', { name: 'Join the waiting list' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/spaces'));
  });

  it('a space you’re already in opens straight away', async () => {
    server.use(...signedInHandlers());
    const { router } = renderApp('/space/night');
    await waitFor(() => expect(router.state.location.pathname).toBe('/out-there'));
  });

  it('after signing in, the remembered space comes first', async () => {
    server.use(...signedInHandlers());
    rememberJoin('faith');
    const { router } = renderApp('/');
    await waitFor(() => expect(router.state.location.pathname).toBe('/space/faith'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Faith and doubt' })).toBeInTheDocument();
    expect(pendingJoin()).toBeNull();
  });

  it('every space can share the link to its page', async () => {
    server.use(...signedInHandlers());
    const user = userEvent.setup();
    const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    renderApp('/out-there?space=night');
    const head = await screen.findByRole('region', { name: 'Night owls' });
    await user.click(within(head).getByRole('button', { name: 'Share' }));
    expect(copy).toHaveBeenCalledWith('https://niamind.com/spaces/night');
    expect(await screen.findByText('Link to its page copied.')).toBeInTheDocument();
  });
});
