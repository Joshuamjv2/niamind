import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/server';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { sharedCount } from './RequestCard';

beforeEach(() => server.use(...signedInHandlers()));

describe('a friend request', () => {
  it('shows how many spaces you share, and their posts in each', async () => {
    renderApp('/circle');
    const more = await screen.findByRole('button', { name: /You share 3 spaces/ });
    await userEvent.click(more);
    const list = screen.getByRole('list', { name: 'Spaces you share with Wanjiru' });

    // a space they posted in
    await userEvent.click(within(list).getByRole('button', { name: 'Slow walks' }));
    const walks = await screen.findByRole('dialog', { name: 'Wanjiru in Slow walks' });
    expect(await within(walks).findByText(/Took the long way round the lake/)).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');

    // one they haven't: a kind word, and the way into the space
    await userEvent.click(within(list).getByRole('button', { name: 'Small gardens' }));
    const garden = await screen.findByRole('dialog', { name: 'Wanjiru in Small gardens' });
    expect(await within(garden).findByText(/Wanjiru hasn’t posted in Small gardens yet/)).toBeInTheDocument();
    expect(within(garden).getByRole('link', { name: 'See the space' })).toHaveAttribute('href', '/space/garden');
    await userEvent.keyboard('{Escape}');

    // and the request is still right there
    expect(screen.getByRole('button', { name: 'Accept Wanjiru' })).toBeInTheDocument();
  });

  it('says 4+ past four', () => {
    expect(sharedCount(3)).toBe('You share 3 spaces');
    expect(sharedCount(5)).toBe('You share 4+ spaces');
  });
});
