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
    await user.click(within(head).getByRole('button', { name: 'More for Night owls' }));
    await user.click(await screen.findByRole('button', { name: 'Share' }));
    expect(copy).toHaveBeenCalledWith('https://niamind.com/spaces/night');
    expect(await screen.findByText('Link to its page copied.')).toBeInTheDocument();
  });
});

describe('leaving and looking after a space', () => {
  it('asks before you leave', async () => {
    server.use(...signedInHandlers());
    const leave = vi.spyOn(api, 'leaveSpace');
    const user = userEvent.setup();
    const { router } = renderApp('/out-there?space=night');
    // Leave lives in the ⋯ menu, never right under Post here
    expect(screen.queryByRole('button', { name: 'Leave' })).toBeNull();
    await user.click(await screen.findByRole('button', { name: 'More for Night owls' }));
    await user.click(await screen.findByRole('button', { name: 'Leave Night owls' }));
    const ask = await screen.findByRole('dialog', { name: 'Leave Night owls?' });
    expect(within(ask).getByText('Your posts here are hidden until you come back.')).toBeInTheDocument();
    await user.click(within(ask).getByRole('button', { name: 'Stay' }));
    expect(leave).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'More for Night owls' }));
    await user.click(await screen.findByRole('button', { name: 'Leave Night owls' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Leave Night owls?' })).getByRole('button', { name: 'Leave' }));
    await waitFor(() => expect(leave).toHaveBeenCalledWith('night'));
    await waitFor(() => expect(router.state.location.search).toEqual({}));
  });

  it('the people who look after a space can add another keeper', async () => {
    server.use(...signedInHandlers());
    await api.createSpace({ title: 'Ink and healing', about: 'For people getting tattooed at the studio, and healing.', colour: '#FBD8C4' });
    const add = vi.spyOn(api, 'addKeeper');
    const user = userEvent.setup();
    renderApp('/spaces');
    const row = (await screen.findByRole('heading', { name: 'Ink and healing' })).closest('article') as HTMLElement;
    await user.click(within(row).getByRole('button', { name: 'Edit' }));
    const sheet = await screen.findByRole('dialog', { name: 'Edit your space' });
    const keepers = within(sheet).getByRole('region', { name: 'Keepers' });
    await user.type(within(keepers).getByRole('textbox', { name: 'Add a keeper by their handle' }), 'kito');
    await user.click(within(keepers).getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(add).toHaveBeenCalledWith(expect.any(String), 'kito'));
    expect(await within(keepers).findByText('@kito')).toBeInTheDocument();
  });
});
