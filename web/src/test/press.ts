import { waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

/** Tap a button once it can be tapped, as a person would (it may be waiting for something to load). */
export async function press(find: () => HTMLElement) {
  await waitFor(() => expect(find()).toBeEnabled());
  await userEvent.click(find());
}
