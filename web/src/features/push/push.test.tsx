import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { emptyBook } from '@/data/journal/book';
import { mockJournal } from '@/data/api/journal';
import { ownName, PhoneJournal } from '@/data/device/db';
import { useOldPages } from '@/data/journal/moving';
import { browser, placeFor, type Place } from '@/data/push/browser';
import { pushApi, usePush } from '@/data/push/push';
import { useAuth } from '@/features/auth/store';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { server } from '@/test/server';
import { offerAfterLetter, usePushSheet } from './pushSteps';

const ADDRESS = { endpoint: 'https://fcm.googleapis.com/x', p256dh: 'p', auth: 'a' };
function phone(place: Place, answer: NotificationPermission = 'granted') {
  vi.spyOn(browser, 'place').mockReturnValue(place);
  vi.spyOn(browser, 'allowed').mockReturnValue(answer === 'granted');
  vi.spyOn(browser, 'address').mockResolvedValue(ADDRESS);
  const forget = vi.spyOn(browser, 'forget').mockResolvedValue(ADDRESS.endpoint);
  return {
    ask: vi.spyOn(browser, 'ask').mockResolvedValue(answer),
    forget,
    on: vi.spyOn(pushApi, 'on'),
    off: vi.spyOn(pushApi, 'off'),
  };
}
beforeEach(() => {
  server.use(...signedInHandlers());
  usePushSheet.setState({ step: null, who: '' });
  for (const k of Object.keys(localStorage)) if (k.startsWith('niamind.push')) localStorage.removeItem(k);
  emptyBook();
});
afterEach(() => void vi.restoreAllMocks());
const dialog = (name: string) => screen.findByRole('dialog', { name });
const toggle = (name: RegExp) => screen.findByRole('switch', { name });

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1';
const ANDROID =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';
const MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15';
it.each<[string, Partial<Parameters<typeof placeFor>[0]>, Place]>([
  ['iPhone in Safari', { userAgent: IPHONE }, 'home'],
  ['iPhone from the Home Screen', { userAgent: IPHONE, home: true, can: true, permission: 'default' }, 'ready'],
  ['iPhone 8 on iOS 16.7', { userAgent: IPHONE.replace('17_2', '16_7') }, 'home'],
  ['iPhone on iOS 16.3', { userAgent: IPHONE.replace('17_2', '16_3') }, 'old'],
  ['iPhone inside Instagram', { userAgent: `${IPHONE} Instagram 300.0` }, 'inapp'],
  ['iPad saying it is a Mac', { userAgent: MAC, maxTouchPoints: 5 }, 'home'],
  ['a real Mac', { userAgent: MAC, can: true, permission: 'default' }, 'ready'],
  ['Android', { userAgent: ANDROID, can: true, permission: 'default' }, 'ready'],
  ['Android, said no', { userAgent: ANDROID, can: true, permission: 'denied' }, 'blocked'],
  ['Android inside LinkedIn', { userAgent: `${ANDROID} LinkedInApp` }, 'inapp'],
  ['something old', { userAgent: 'Mozilla/5.0' }, 'none'],
])('knows where it is: %s', (_, o, place) => {
  expect(placeFor({ userAgent: '', maxTouchPoints: 0, home: false, can: false, ...o })).toBe(place);
});

it('Settings: on, quieter choices, off', async () => {
  const p = phone('ready');
  renderApp('/settings?part=notifications');
  const on = await toggle(/On this device/);
  expect(on).not.toBeChecked();
  expect(screen.queryByRole('switch', { name: /Quiet at night/ })).toBeNull();
  await userEvent.click(on);
  await waitFor(() => expect(p.on).toHaveBeenLastCalledWith(ADDRESS, { quiet: true, hide: false }));
  await userEvent.click(await toggle(/Hide names on the lock screen/));
  await waitFor(() => expect(p.on).toHaveBeenLastCalledWith(ADDRESS, { quiet: true, hide: true }));
  await userEvent.click(await toggle(/Quiet at night/));
  await waitFor(() => expect(p.on).toHaveBeenLastCalledWith(ADDRESS, { quiet: false, hide: true }));
  await userEvent.click(await toggle(/On this device/));
  await waitFor(() => expect(p.off).toHaveBeenCalledWith(ADDRESS.endpoint));
  expect(await toggle(/On this device/)).not.toBeChecked();
});

it('remembers, and gives the address again next time; signing out ends it', async () => {
  localStorage.setItem('niamind.push', JSON.stringify({ user: 'u1', quiet: false, hide: true }));
  const p = phone('ready');
  renderApp('/settings?part=notifications');
  await waitFor(() => expect(p.on).toHaveBeenCalledWith(ADDRESS, { quiet: false, hide: true }));
  expect(await toggle(/On this device/)).toBeChecked();
  await useAuth.getState().signOut();
  expect(p.forget).toHaveBeenCalled();
  expect(localStorage.getItem('niamind.push')).toBeNull();
});

it('someone else signing in here never keeps the last person’s', async () => {
  localStorage.setItem('niamind.push', JSON.stringify({ user: 'someone-else', quiet: false, hide: true }));
  const p = phone('ready');
  renderApp('/settings?part=notifications');
  expect(await toggle(/On this device/)).not.toBeChecked();
  await waitFor(() => expect(p.forget).toHaveBeenCalled());
  expect(p.on).not.toHaveBeenCalled();
});

it('not offered at all when the server can’t send them', async () => {
  phone('ready');
  vi.spyOn(pushApi, 'key').mockResolvedValue(null);
  renderApp('/settings');
  await screen.findByRole('switch', { name: 'Let people share my posts' });
  await waitFor(() => expect(usePush.getState().key).toBeNull());
  expect(screen.queryByRole('link', { name: /Notifications/ })).toBeNull();
});

it('asks once after a letter, and says what to do if the browser says no', async () => {
  phone('ready', 'denied');
  renderApp('/circle');
  await waitFor(() => expect(usePush.getState().key).toBeTruthy());
  offerAfterLetter('u1', 'Sam');
  const box = await dialog('Your letter is on its way');
  expect(within(box).getByText('Want to know when Sam writes back?')).toBeInTheDocument();
  await userEvent.click(within(box).getByRole('button', { name: 'Turn on' }));
  await userEvent.click(
    within(await dialog('Notifications are blocked'))
      .getAllByRole('button', { name: 'Close' })
      .at(-1)!,
  );
  offerAfterLetter('u1', 'Sam');
  expect(usePushSheet.getState().step).toBeNull();
});

it('on an iPhone: pages still on the phone move first, then the Home Screen steps', async () => {
  const old = new PhoneJournal(ownName('u1'));
  await old.journal.put({ id: 'p1', date: Date.now(), text: 'Dear me', ctx: null });
  localStorage.setItem('niamind.push.asked.move.u1', '1'); // asked before, and put off
  phone('home');
  renderApp('/settings?part=notifications');
  await waitFor(() => expect(useOldPages.getState().found).toMatchObject({ pages: 1, sure: true }));
  await userEvent.click(await toggle(/On this device/));
  await userEvent.click(
    within(await dialog('Move your journal to your account?')).getByRole('button', { name: 'Move it' }),
  );
  await dialog('Add Niamind to your Home Screen');
  expect(mockJournal.entries.get('p1')?.row).toMatchObject({ text: 'Dear me' });
  expect(await old.journal.count()).toBe(0);
});

it('on an iPhone with an empty journal: straight to the steps', async () => {
  phone('home');
  renderApp('/settings?part=notifications');
  await userEvent.click(await toggle(/On this device/));
  expect(within(await dialog('Add Niamind to your Home Screen')).getAllByRole('listitem')).toHaveLength(3);
});

it('Updates offers them until they’re on, or you say no thanks', async () => {
  const p = phone('ready');
  const first = renderApp('/updates');
  const row = within(await screen.findByRole('region', { name: 'Notifications' }));
  await userEvent.click(row.getByRole('button', { name: 'Turn on' }));
  await waitFor(() => expect(p.on).toHaveBeenCalled());
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Notifications' })).toBeNull());
  first.unmount();
  for (const k of Object.keys(localStorage)) if (k.startsWith('niamind.push')) localStorage.removeItem(k);
  const second = renderApp('/updates');
  await userEvent.click(await screen.findByRole('button', { name: 'No thanks' }));
  second.unmount();
  renderApp('/updates');
  await screen.findByRole('region', { name: 'Today' });
  await waitFor(() => expect(usePush.getState().key).toBeTruthy());
  expect(screen.queryByRole('region', { name: 'Notifications' })).toBeNull();
});
