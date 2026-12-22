import { screen, waitFor, within } from '@testing-library/react';
import { server } from '@/test/server';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { db } from '@/data/api/mock/state';

beforeEach(() => server.use(...signedInHandlers()));

describe('the bell', () => {
  it('shows a dot while there is something new, and opening Updates clears it', async () => {
    renderApp('/');
    const quick = await screen.findByRole('navigation', { name: 'Quick' });
    const bell = await within(quick).findByRole('link', { name: 'Updates, something new' });
    expect(bell).toHaveAttribute('href', '/updates');
  });

  it('lists today then earlier, new ones marked, each going to the right place', async () => {
    renderApp('/updates');
    const today = await screen.findByRole('region', { name: 'Today' });
    expect(within(today).getByText('A letter from Sam is here')).toBeInTheDocument();
    expect(screen.getByText('Your letter to Amina arrived')).toBeInTheDocument();
    expect(within(today).getByRole('link', { name: 'Go to Slow walks' })).toHaveAttribute(
      'href',
      '/out-there?space=walks',
    );
    expect(within(today).getAllByLabelText('New')).toHaveLength(2);
    const earlier = screen.getByRole('region', { name: 'Earlier' });
    expect(within(earlier).getByText('Football at 2am wasn’t approved')).toBeInTheDocument();
    expect(within(earlier).getByText('Needs a clearer name')).toBeInTheDocument();
    expect(within(earlier).getByRole('link', { name: 'See why' })).toHaveAttribute('href', '/spaces');
    expect(within(earlier).getByText('Your report was looked at')).toBeInTheDocument();
    // looking is enough: the dot goes
    await waitFor(() => expect(db.updatesSeen && db.updatesSeen > db.updates[0]!.at).toBe(true));
    const quick = screen.getByRole('navigation', { name: 'Quick' });
    await waitFor(() => expect(within(quick).getByRole('link', { name: 'Updates' })).toBeInTheDocument());
  });
});
