import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/server';
import { signedInHandlers, signedOutHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { api } from '@/data/api';
import { db } from '@/data/api/mock/state';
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
    expect(join).toHaveBeenCalledWith('money', { agreeRules: false, via: 'page', shown: false });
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
    expect(copy).toHaveBeenCalledWith('https://niamind.com/spaces/night?invited=1');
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
    await user.click(
      within(await screen.findByRole('dialog', { name: 'Leave Night owls?' })).getByRole('button', { name: 'Leave' }),
    );
    await waitFor(() => expect(leave).toHaveBeenCalledWith('night'));
    await waitFor(() => expect(router.state.location.search).toEqual({}));
  });

  it('the people who look after a space can add another keeper', async () => {
    server.use(...signedInHandlers());
    Object.assign(
      db.spaces.find((s) => s.id === 'night')!,
      { mine: true, canEdit: true },
    );
    const add = vi.spyOn(api, 'addKeeper');
    const save = vi.spyOn(api, 'updateSpace');
    const user = userEvent.setup();
    renderApp('/out-there?space=night');
    const head = await screen.findByRole('region', { name: 'Night owls' });
    await user.click(within(head).getByRole('button', { name: 'Edit' }));
    const sheet = await screen.findByRole('dialog', { name: 'Edit your space' });
    const keepers = within(sheet).getByRole('region', { name: 'Keepers' });
    // the start of a name is enough: they come up, and picking one puts their handle in
    const box = within(keepers).getByRole('combobox', { name: 'Add a keeper by their name or handle' });
    await user.type(box, 'zzz');
    expect(await within(keepers).findByText('Nobody in this space by that name')).toBeInTheDocument();
    await user.clear(box);
    await user.type(box, 'kit');
    await user.click(await within(keepers).findByRole('option', { name: /Kito/ }));
    expect(box).toHaveValue('@kito');
    expect(within(keepers).queryByRole('option')).toBeNull();
    await user.click(within(keepers).getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(add).toHaveBeenCalledWith(expect.any(String), '@kito'));
    expect(await within(keepers).findByText('@kito')).toBeInTheDocument();
    // taking someone off asks first, and wants their handle
    const remove = vi.spyOn(api, 'removeKeeper');
    await user.click(within(keepers).getByRole('button', { name: /^Take Kito/ }));
    const sure = within(await screen.findByRole('dialog', { name: /^Remove Kito/ }));
    await user.type(sure.getByRole('textbox'), '@kit');
    expect(sure.getByRole('button', { name: 'Remove' })).toBeDisabled();
    await user.type(sure.getByRole('textbox'), 'o');
    expect(remove).not.toHaveBeenCalled();
    await user.click(sure.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(within(keepers).queryByText('@kito')).toBeNull());
    expect(remove).toHaveBeenCalledWith('night', '@kito');
    expect(save).not.toHaveBeenCalled(); // adding a keeper isn't "Save changes": the sheet stays
  });
});

describe('a space that won’t open', () => {
  it('is gone: says so, with somewhere to go', async () => {
    server.use(...signedInHandlers());
    const { router } = renderApp('/space/nowhere');
    expect(await screen.findByText('That space isn’t here any more.')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Find a space' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/spaces'));
  });

  it('no connection: never says it’s gone, and can try again', async () => {
    server.use(...signedInHandlers());
    vi.spyOn(api, 'space').mockRejectedValue(new Error('offline'));
    vi.spyOn(api, 'post').mockRejectedValue(new Error('offline'));
    const { router } = renderApp('/space/money');
    expect(await screen.findByRole('button', { name: 'Try again' }, { timeout: 8000 })).toBeInTheDocument();
    expect(screen.queryByText(/isn’t here any more/)).toBeNull();
    await router.navigate({ to: '/posts/$id', params: { id: 'p1' } });
    expect(await screen.findByRole('button', { name: 'Try again' }, { timeout: 8000 })).toBeInTheDocument();
    expect(screen.queryByText(/isn’t here any more/)).toBeNull();
  }, 20_000);
});
