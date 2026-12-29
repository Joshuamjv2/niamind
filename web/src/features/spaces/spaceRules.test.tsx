import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/server';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { api } from '@/data/api';

beforeEach(() => server.use(...signedInHandlers()));

const ABOUT = 'Matchday chat at any hour, from kick-off to the final whistle.';

async function startSheet() {
  renderApp('/spaces');
  await userEvent.click(await screen.findByRole('button', { name: 'Start a space' }));
  return screen.findByRole('dialog', { name: 'Start a space' });
}

describe('starting a space with a look and house rules', () => {
  it('picks an emoji, adds rules from the quick start and of its own, reorders them', async () => {
    const sheet = await startSheet();
    await userEvent.type(within(sheet).getByLabelText('Name'), 'Football at 2am');
    await userEvent.type(within(sheet).getByLabelText('What’s it about?'), ABOUT);
    await userEvent.click(within(sheet).getByRole('radio', { name: 'Emoji' }));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Use ⚽' }));
    await userEvent.click(within(sheet).getByRole('button', { name: '+ Be kind' }));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Write your own rule' }));
    await userEvent.type(within(sheet).getByLabelText('Rule 2'), 'No spoilers before the highlights');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Move rule 2 up' }));
    expect(within(sheet).getByLabelText('Rule 1')).toHaveValue('No spoilers before the highlights');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Start it' }));
    await screen.findByText('Sent. We’ll tell you when it’s open.');
    const made = (await api.findSpaces('football'))[0]!;
    expect(made.initial).toBe('⚽');
    expect(made.rules).toEqual([
      { title: 'No spoilers before the highlights' },
      { title: 'Be kind', detail: 'Disagree with ideas, never with people.' },
    ]);
  });

  it('starts with our small drawing until something else is picked', async () => {
    const made = vi.spyOn(api, 'createSpace');
    renderApp('/spaces');
    await userEvent.click((await screen.findAllByRole('button', { name: /^Start a/ }))[0]!);
    const sheet = await screen.findByRole('dialog', { name: 'Start a space' });
    expect(within(sheet).getByRole('radio', { name: 'Ours' })).toBeChecked();
    await userEvent.type(within(sheet).getByLabelText('Name'), 'Slow walks');
    await userEvent.type(
      within(sheet).getByLabelText('What’s it about?'),
      'Easy walks around town after work, at a gentle pace.',
    );
    await userEvent.click(within(sheet).getByRole('button', { name: 'Start it' }));
    await waitFor(() => expect(made).toHaveBeenCalled());
    expect(made.mock.calls[0]![0]).toMatchObject({ ours: true });
    expect(made.mock.calls[0]![0].mark).toBeUndefined();
  });

  it('will not start with an empty rule', async () => {
    const sheet = await startSheet();
    await userEvent.type(within(sheet).getByLabelText('Name'), 'Empty rules');
    await userEvent.type(within(sheet).getByLabelText('What’s it about?'), ABOUT);
    await userEvent.click(within(sheet).getByRole('button', { name: 'Write your own rule' }));
    expect(within(sheet).getByRole('button', { name: 'Start it' })).toBeDisabled();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Remove rule 1' }));
    expect(within(sheet).getByRole('button', { name: 'Start it' })).toBeEnabled();
  });
});

describe('joining a space that has house rules', () => {
  it('shows the rules first, and joining agrees to them', async () => {
    await api.createSpace({
      title: 'Quiet readers',
      about: ABOUT,
      colour: '#FFF1C7',
      rules: [{ title: 'No spoilers', detail: 'Mark them, or wait a week.' }],
    });
    // someone else's space: pretend we didn't start it
    const { useCreate } = await import('@/features/create/createStore');
    const s = { ...(await api.findSpaces('quiet'))[0]!, mine: false, joined: false };
    renderApp('/spaces');
    useCreate.getState().previewJoin(s);
    const sheet = await screen.findByRole('dialog', { name: 'Quiet readers' });
    const rules = within(sheet).getByRole('region', { name: 'House rules' });
    expect(rules).toHaveTextContent('No spoilers');
    expect(rules).toHaveTextContent('Mark them, or wait a week.');
    expect(within(sheet).getByRole('button', { name: 'Agree and join' })).toBeInTheDocument();
  });
});

describe('editing your space', () => {
  it('saves changes, and offers to delete only while it forms', async () => {
    await api.createSpace({ title: 'Changed my mind', about: ABOUT, colour: '#FFF1C7' });
    renderApp('/spaces');
    const row = (await screen.findByRole('heading', { name: 'Changed my mind' })).closest('article') as HTMLElement;
    await userEvent.click(within(row).getByRole('button', { name: 'Edit' }));
    const sheet = await screen.findByRole('dialog', { name: 'Edit your space' });
    const about = within(sheet).getByLabelText('What’s it about?');
    await userEvent.clear(about);
    await userEvent.type(about, 'Too short now.');
    expect(within(sheet).getByRole('button', { name: 'Save changes' })).toBeDisabled();
    await userEvent.type(about, ' But now it says enough for people to know what it is.');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save changes' }));
    await waitFor(async () => expect((await api.findSpaces('changed'))[0]!.about).toMatch(/now it says enough/));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit your space' })).toBeNull());

    await userEvent.click(within(row).getByRole('button', { name: 'Edit' }));
    const again = await screen.findByRole('dialog', { name: 'Edit your space' });
    await userEvent.click(within(again).getByRole('button', { name: 'Delete this space' }));
    // it holds things, so you type its name first
    const del = within(again).getAllByRole('button', { name: 'Delete' }).at(-1)!;
    expect(del).toBeDisabled();
    await userEvent.type(
      within(again).getByRole('textbox', { name: /Type Changed my mind to delete it/ }),
      'changed my mind',
    );
    await userEvent.click(del);
    await waitFor(async () => expect(await api.findSpaces('changed')).toEqual([]));
  });
});
