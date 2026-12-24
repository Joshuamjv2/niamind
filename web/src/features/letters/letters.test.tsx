import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/server';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { api } from '@/data/api';
import { press } from '@/test/press';

beforeEach(() => server.use(...signedInHandlers()));

describe('a saved signature', () => {
  afterEach(() => localStorage.clear());

  it('signs new letters by itself, and can be set aside for one letter or forgotten', async () => {
    localStorage.setItem('niamind.signature.u1', 'M3 40 Q20 10 40 40 L60 20');
    const { router } = renderApp('/letters/new?to=sam');
    expect(await screen.findByText('Signed with your saved signature.')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: 'Your letter' }), 'Hello.');
    await press(() => screen.getByRole('button', { name: 'See it before sealing' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Seal and send' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/circle'));
    expect((await api.letters()).find((l) => l.dir === 'out')!.signature).toBe('M3 40 Q20 10 40 40 L60 20');
  });

  it('forget it clears it from this device', async () => {
    localStorage.setItem('niamind.signature.u1', 'M3 40 L60 20');
    renderApp('/letters/new?to=sam');
    await userEvent.click(await screen.findByRole('button', { name: 'Forget it' }));
    expect(localStorage.getItem('niamind.signature.u1')).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'Remember my signature on this device' })).toBeChecked();
  });
});

describe('writing a letter', () => {
  it('shows it exactly as it will arrive, and only then seals it (one stamp)', async () => {
    const { router } = renderApp('/letters/new?to=sam');
    expect(await screen.findByRole('img', { name: '3 of 10 stamps left this week' })).toBeInTheDocument();
    const see = screen.getByRole('button', { name: 'See it before sealing' });
    expect(see).toBeDisabled();
    await userEvent.type(screen.getByRole('textbox', { name: 'Your letter' }), 'Dear Sam, the jacaranda is out.');
    await press(() => see);

    const preview = await screen.findByLabelText('Letter preview');
    expect(within(preview).getByText('To Sam,')).toBeInTheDocument(); // addressed, but no "with care,"
    expect(within(preview).queryByText('with care,')).toBeNull();
    expect(screen.getByText('Before you seal it')).toBeInTheDocument();
    expect((await api.letters()).filter((l) => l.dir === 'out')).toHaveLength(0); // nothing sent yet

    await userEvent.click(screen.getByRole('button', { name: 'Keep writing' }));
    expect(screen.getByRole('textbox', { name: 'Your letter' })).toHaveValue('Dear Sam, the jacaranda is out.');
    await press(() => screen.getByRole('button', { name: 'See it before sealing' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Seal and send' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/circle'));
    const out = (await api.letters()).filter((l) => l.dir === 'out');
    expect(out[0]).toMatchObject({ personId: 'sam', person: { name: 'Sam' }, status: 'sealed' });
    expect((await api.stamps()).left).toBe(2);
    expect(await screen.findByRole('img', { name: '2 of 10 stamps left this week' })).toBeInTheDocument();
  });

  it('if the stamp count cannot be loaded, sealing is still allowed (the server decides)', async () => {
    const real = api.stamps;
    api.stamps = () => Promise.reject(new Error('offline'));
    try {
      renderApp('/letters/new?to=sam');
      await userEvent.type(await screen.findByRole('textbox', { name: 'Your letter' }), 'Hi.');
      const see = screen.getByRole('button', { name: 'See it before sealing' });
      await waitFor(() => expect(see).toBeEnabled());
      await press(() => see);
      expect(await screen.findByRole('button', { name: 'Seal and send' })).toBeEnabled();
    } finally {
      api.stamps = real;
    }
  });

  it('with no stamps left, you can look but not seal', async () => {
    for (let i = 0; i < 3; i += 1)
      await api.sendLetter({ to: 'sam', body: 'hi', paper: 'cream', style: 'plain', signature: '' });
    renderApp('/letters/new?to=sam');
    expect(await screen.findByRole('img', { name: '0 of 10 stamps left this week' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('out of stamps');
    await userEvent.type(screen.getByRole('textbox', { name: 'Your letter' }), 'Soon.');
    await press(() => screen.getByRole('button', { name: 'See it before sealing' }));
    expect(await screen.findByRole('button', { name: 'Seal and send' })).toBeDisabled();
  });
});

describe('the circle', () => {
  it('a request can be put aside quietly, and letters show who they are from', async () => {
    renderApp('/circle');
    expect(await screen.findByText('From Sam')).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Not now, Wanjiru' }));
    await waitFor(() => expect(screen.queryByText('Wanjiru')).toBeNull());
    expect((await api.circle()).friends.map((f) => f.id)).not.toContain('wanjiru');
  });
});

describe('someone’s card', () => {
  it('opens from a post, says where you both are, and asks to be friends', async () => {
    renderApp('/out-there');
    await userEvent.click((await screen.findAllByRole('button', { name: 'About Amina' }))[0]!);
    const sheet = await screen.findByRole('dialog', { name: 'Amina' });
    expect(await within(sheet).findByText('You are both in Night owls.')).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Ask to be friends' }));
    expect(await within(sheet).findByText('You asked to be friends. Waiting to hear back.')).toBeInTheDocument();
    expect((await api.circle()).asked.map((p) => p.id)).toEqual(['amina']);
  });

  it('for a friend, offers a letter', async () => {
    renderApp('/circle');
    await userEvent.click(await screen.findByRole('button', { name: 'About Amara' }));
    const sheet = await screen.findByRole('dialog', { name: 'Amara' });
    expect(await within(sheet).findByRole('link', { name: 'Write a letter' })).toHaveAttribute(
      'href',
      '/letters/new?to=amara',
    );
  });
});

describe('letters you sent', () => {
  it('your letters list holds letters to you; ones you sent wait under "on their way"', async () => {
    await api.sendLetter({
      to: 'sam',
      body: 'Thinking of you today.',
      paper: 'sky',
      style: 'hand',
      signature: 'M1 2 C3 4 5 6 7 8',
    });
    renderApp('/circle');
    expect(await screen.findByText('From Sam')).toBeInTheDocument();
    expect(screen.queryByText('To Sam')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '1 letter on its way' }));
    const sheet = await screen.findByRole('dialog', { name: 'On their way' });
    expect(within(sheet).getByText('To Sam')).toBeInTheDocument();
    expect(within(sheet).getByText(/When a letter arrives, it’s theirs/)).toBeInTheDocument();
  });

  it('nothing on its way, no button', async () => {
    renderApp('/circle');
    await screen.findByText('From Sam');
    expect(screen.queryByRole('button', { name: /on (its|their) way/ })).not.toBeInTheDocument();
  });
});
