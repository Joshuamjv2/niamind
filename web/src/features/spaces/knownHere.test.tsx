import { render, screen } from '@testing-library/react';
import { KnownHere } from './KnownHere';
import { PEOPLE } from '@/mocks/data';

const who = (id: string) => PEOPLE.find((p) => p.id === id)!;

describe('friends in a space', () => {
  it('names them', () => {
    render(
      <KnownHere
        full
        space={{
          known: [{ person: who('sam') }, { person: who('amara') }],
        }}
      />,
    );
    expect(screen.getByText('Sam and Amara are here')).toBeInTheDocument();
  });

  it('one person, and never a number past three', () => {
    const { rerender } = render(<KnownHere space={{ known: [{ person: who('sam') }] }} />);
    expect(screen.getByText('Sam is here')).toBeInTheDocument();
    rerender(
      <KnownHere
        space={{
          known: [{ person: who('sam') }, { person: who('amara') }, { person: who('ruth') }],
          knownMore: true,
        }}
      />,
    );
    expect(screen.getByText('Sam, Amara, Ruth and other friends are here')).toBeInTheDocument();
    expect(screen.queryByText(/\d/)).toBeNull();
  });

  it('shows nothing when no friend shows there', () => {
    const { container } = render(<KnownHere space={{ known: [] }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
