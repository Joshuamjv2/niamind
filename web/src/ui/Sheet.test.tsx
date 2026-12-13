import { render } from '@testing-library/react';
import { Sheet } from './Sheet';

describe('Sheet', () => {
  it('a late close event after we closed it ourselves does not call onClose', () => {
    const onClose = vi.fn();
    const { rerender, getByRole } = render(<Sheet open title="A" onClose={onClose}>x</Sheet>);
    const dialog = getByRole('dialog', { name: 'A' });
    rerender(<Sheet open={false} title="A" onClose={onClose}>x</Sheet>);
    dialog.dispatchEvent(new Event('close'));
    expect(onClose).not.toHaveBeenCalled();
  });
  it('a close the person makes (Escape) does call onClose', () => {
    const onClose = vi.fn();
    const { getByRole } = render(<Sheet open title="A" onClose={onClose}>x</Sheet>);
    getByRole('dialog', { name: 'A' }).dispatchEvent(new Event('close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
