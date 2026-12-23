/**
 * Reaching other people (posting, commenting, letters…) needs a confirmed email. When the server says so, the app
 * asks for the 6 digits right there (features/auth/ConfirmEmail.tsx), and what they were doing goes through.
 */
type Ask = (path: string) => Promise<boolean>;
let ask: Ask | null = null;
let asking: Promise<boolean> | null = null;
export const setConfirmAsker = (fn: Ask | null) => void (ask = fn);

/** True once it's confirmed; false if they'd rather not now. Two things at once ask only once. */
export function confirmFirst(path: string): Promise<boolean> {
  if (!ask) return Promise.resolve(false);
  asking ??= ask(path).finally(() => (asking = null));
  return asking;
}
