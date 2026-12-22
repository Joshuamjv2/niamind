import { render, screen } from '@testing-library/react';
import { KnownHere } from './KnownHere';
import { PEOPLE } from '@/mocks/data';

const who = (id: string) => PEOPLE.find((p) => p.id === id)!;

describe('people you know in a space', () => {
  it('names friends first, then where you know the others from', () => {
    render(
      <KnownHere
        full
        space={{
          known: [
            { person: who('sam'), friend: true },
            { person: who('amara'), friend: true },
            { person: who('wanjiru'), friend: false, via: 'Night owls' },
          ],
        }}
      />,
    );
    expect(screen.getByText('Sam, Amara and Wanjiru are here')).toBeInTheDocument();
    expect(screen.getByText('You know Wanjiru from Night owls')).toBeInTheDocument();
  });

  it('one person, and never a number past three', () => {
    const { rerender } = render(<KnownHere space={{ known: [{ person: who('sam'), friend: true }] }} />);
    expect(screen.getByText('Sam is here')).toBeInTheDocument();
    rerender(
      <KnownHere
        space={{
          known: [
            { person: who('sam'), friend: true },
            { person: who('amara'), friend: true },
            { person: who('ruth'), friend: true },
          ],
          knownMore: true,
        }}
      />,
    );
    expect(screen.getByText('Sam, Amara, Ruth and others you know are here')).toBeInTheDocument();
    expect(screen.queryByText(/\d/)).toBeNull();
  });

  it('shows nothing when you know nobody there', () => {
    const { container } = render(<KnownHere space={{ known: [] }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
