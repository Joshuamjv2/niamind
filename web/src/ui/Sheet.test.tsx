import { act, render, screen } from '@testing-library/react';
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

it('follows the visible part of the screen when a phone keyboard slides it', () => {
  const vv = Object.assign(new EventTarget(), { height: 667, offsetTop: 0 });
  vi.stubGlobal('visualViewport', vv);
  render(<Sheet open onClose={() => {}} title="Code">hi</Sheet>);
  const d = screen.getByRole('dialog', { name: 'Code' });
  expect(d).toHaveStyle({ height: '667px', top: '0px' });
  Object.assign(vv, { height: 330, offsetTop: 210 });
  act(() => void vv.dispatchEvent(new Event('scroll')));
  expect(d).toHaveStyle({ height: '330px', top: '210px' });
  vi.unstubAllGlobals();
});
