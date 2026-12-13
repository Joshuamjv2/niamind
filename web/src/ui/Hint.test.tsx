import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Hint, resetHints } from './Hint';

beforeEach(() => resetHints());

describe('Hint', () => {
  it('shows the first time only', () => {
    const first = render(<Hint id="t">A tip</Hint>);
    expect(screen.getByText('A tip')).toBeInTheDocument();
    first.unmount();
    render(<Hint id="t">A tip</Hint>);
    expect(screen.queryByText('A tip')).not.toBeInTheDocument();
  });

  it('hides right away with the ×, and other hints are separate', async () => {
    render(
      <>
        <Hint id="a">First tip</Hint>
        <Hint id="b">Second tip</Hint>
      </>,
    );
    await userEvent.click(screen.getAllByRole('button', { name: 'Hide this tip' })[0]!);
    expect(screen.queryByText('First tip')).not.toBeInTheDocument();
    expect(screen.getByText('Second tip')).toBeInTheDocument();
  });

  it('can all be shown again', () => {
    render(<Hint id="c">Again</Hint>).unmount();
    resetHints();
    render(<Hint id="c">Again</Hint>);
    expect(screen.getByText('Again')).toBeInTheDocument();
  });
});
