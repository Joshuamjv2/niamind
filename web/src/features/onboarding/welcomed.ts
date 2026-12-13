/** Whether this person has been through (or skipped) the welcome, on this device. */
const key = (id: string) => `niamind.welcomed.${id}`;

export function isWelcomed(userId: string | undefined): boolean {
  if (!userId) return true;
  try {
    return localStorage.getItem(key(userId)) === '1';
  } catch {
    return true;
  }
}

export function markWelcomed(userId: string | undefined) {
  if (!userId) return;
  try {
    localStorage.setItem(key(userId), '1');
  } catch {
    /* private mode: they may see the welcome again, which is fine */
  }
}
