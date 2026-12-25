import { render, screen, waitFor, within } from '@testing-library/react';
import { KnownHere } from './KnownHere';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/server';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { PEOPLE } from '@/mocks/data';

const who = (id: string) => PEOPLE.find((p) => p.id === id)!;

describe('friends in a space', () => {
  it('names them', () => {
    render(
      <KnownHere
        full
        space={{
          id: 'night',
          known: [{ person: who('sam') }, { person: who('amara') }],
        }}
      />,
    );
    expect(screen.getByText('Sam and Amara are here')).toBeInTheDocument();
  });

  it('one person, and never a number past three', () => {
    const { rerender } = render(<KnownHere space={{ id: 'night', known: [{ person: who('sam') }] }} />);
    expect(screen.getByText('Sam is here')).toBeInTheDocument();
    rerender(
      <KnownHere
        space={{
          id: 'night',
          known: [{ person: who('sam') }, { person: who('amara') }, { person: who('ruth') }],
          knownMore: true,
        }}
      />,
    );
    expect(screen.getByText('Sam and others are here')).toBeInTheDocument();
    expect(screen.queryByText(/\d/)).toBeNull();
  });

  it('shows nothing when no friend shows there', () => {
    const { container } = render(<KnownHere space={{ id: 'night', known: [] }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('opens the whole list, and someone’s card from it', async () => {
    server.use(...signedInHandlers());
    renderApp('/out-there?space=night');
    await userEvent.click(await screen.findByRole('button', { name: 'Sam and Amara are here' }));
    const sheet = within(await screen.findByRole('dialog', { name: 'Friends here' }));
    await userEvent.click(await sheet.findByRole('button', { name: 'Amara' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Friends here' })).toBeNull());
    expect(await screen.findByRole('dialog', { name: /Amara/ })).toBeInTheDocument();
  });
});
