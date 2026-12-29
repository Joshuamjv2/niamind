import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fireEvent } from '@testing-library/dom';
import { server } from '@/test/server';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { api, clock } from '@/data/api';
import { soonest, toWhen, whenMs } from './WhenPicker';

beforeEach(() => server.use(...signedInHandlers()));

describe('choosing when', () => {
  const now = new Date(2026, 11, 26, 22, 40);
  it('starts an hour or so ahead, over midnight too', () => {
    expect(soonest(now)).toEqual({ day: 1, time: '00:00' });
    expect(soonest(new Date(2026, 11, 26, 14, 5))).toEqual({ day: 0, time: '15:30' });
  });
  it('knows the moment, and a time gone by', () => {
    const at = new Date(2026, 11, 28, 19, 30).getTime();
    expect(whenMs({ day: 2, time: '19:30' }, now)).toBe(at);
    expect(toWhen(at, now)).toEqual({ day: 2, time: '19:30' });
    expect(whenMs({ day: 0, time: '19:30' }, now)).toBeNull();
    expect(whenMs({ day: 1, time: '' }, now)).toBeNull();
  });
});

const tomorrow = (h: number, m = 0) => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, h, m).getTime();
};
const card = async () => within(await screen.findByRole('dialog', { name: /^Join Slow Sunday/ }));

it('plans a room, moves it, and cancels it', async () => {
  renderApp('/out-there?space=night');
  await userEvent.click((await screen.findAllByRole('button', { name: 'Open a room' }))[0]!);
  const form = within(await screen.findByRole('dialog', { name: 'Open a room' }));
  await userEvent.type(await form.findByLabelText('Room name'), 'Slow Sunday check-in');
  await userEvent.click(form.getByRole('button', { name: 'Later' }));
  await userEvent.click(form.getByRole('button', { name: 'Tomorrow' }));
  fireEvent.change(form.getByLabelText('Starts at'), { target: { value: '19:30' } });
  const plan = form.getByRole('button', { name: 'Plan it for tomorrow 7:30 pm' });
  await waitFor(() => expect(plan).toBeEnabled());
  await userEvent.click(plan);
  await waitFor(async () =>
    expect((await api.rooms()).find((r) => r.title.startsWith('Slow Sunday'))?.starts).toBe(tomorrow(19, 30)),
  );
  expect(await api.currentRoom()).toBeNull(); // not in it yet

  await userEvent.click(await within(screen.getByRole('main')).findByRole('button', { name: /Slow Sunday check-in/ }));
  let c = await card();
  await userEvent.click(c.getByRole('button', { name: 'Change the time' }));
  fireEvent.change(c.getByLabelText('Starts at'), { target: { value: '20:00' } });
  await userEvent.click(c.getByRole('button', { name: 'Move it to tomorrow 8 pm' }));
  c = await card();
  expect(await c.findByText('Starts tomorrow 8 pm')).toBeInTheDocument();

  await userEvent.click(c.getByRole('button', { name: 'Cancel the room' }));
  await userEvent.click(c.getByRole('button', { name: 'Yes, cancel it' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: /Slow Sunday check-in/ })).toBeNull());
  expect((await api.rooms()).some((r) => r.title.startsWith('Slow Sunday'))).toBe(false);
}, 20_000);

it('a reminder tapped before it starts opens the room’s card, not an empty room', async () => {
  const id = await api.openRoom({
    title: 'Slow Sunday check-in',
    topic: '',
    spaceId: 'night',
    cap: 6,
    private: true,
    starts: tomorrow(9),
  });
  const { router } = renderApp(`/rooms/${id}`) as unknown as { router: { state: { location: { pathname: string } } } };
  const c = await card();
  expect(c.getByText('482 913')).toBeInTheDocument(); // the host has its code before it starts
  expect(c.getByText(`Starts ${clock(tomorrow(9))}`)).toBeInTheDocument();
  if (router) expect(router.state.location.pathname).toBe('/');
});

it('every week: planned once, a week skipped, then stopped', async () => {
  renderApp('/out-there?space=night');
  await userEvent.click((await screen.findAllByRole('button', { name: 'Open a room' }))[0]!);
  const form = within(await screen.findByRole('dialog', { name: 'Open a room' }));
  await userEvent.type(await form.findByLabelText('Room name'), 'Slow Sunday check-in');
  expect(form.queryByRole('button', { name: 'Every week' })).toBeNull(); // only for later
  await userEvent.click(form.getByRole('button', { name: 'Later' }));
  await userEvent.click(form.getByRole('button', { name: 'Tomorrow' }));
  fireEvent.change(form.getByLabelText('Starts at'), { target: { value: '19:30' } });
  await userEvent.click(form.getByRole('button', { name: 'Every week' }));
  await userEvent.click(form.getByRole('button', { name: 'Plan it for tomorrow 7:30 pm' }));
  const find = async () => (await api.rooms()).find((r) => r.title.startsWith('Slow Sunday') && r.weekly);
  await waitFor(async () => expect(await find()).toBeDefined());

  await userEvent.click(
    (await within(screen.getByRole('main')).findAllByRole('button', { name: /Slow Sunday check-in/ })).at(-1)!,
  );
  const c = await card();
  expect(c.getByText('Starts tomorrow 7:30 pm · every week')).toBeInTheDocument();
  await userEvent.click(c.getByRole('button', { name: 'Skip or stop' }));
  await userEvent.click(c.getByRole('button', { name: 'Skip this week' }));
  await waitFor(async () => expect((await find())?.starts).toBe(tomorrow(19, 30) + 7 * 24 * 60 * 60_000));
  await userEvent.click(await c.findByRole('button', { name: 'Skip or stop' }));
  await waitFor(() => expect(c.getByRole('button', { name: 'Stop for good' })).toBeEnabled());
  await userEvent.click(c.getByRole('button', { name: 'Stop for good' }));
  await waitFor(async () => expect(await find()).toBeUndefined());
}, 20_000);
