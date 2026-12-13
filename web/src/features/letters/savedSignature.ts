/**
 * Your signature, kept on this device only (like your journal and appearance), per account. Letters you write here
 * are signed with it automatically; you can sign differently any time, or forget it.
 */
const key = (userId: string) => `niamind.signature.${userId}`;

export function savedSignature(userId: string | undefined): string {
  if (!userId) return '';
  try {
    return localStorage.getItem(key(userId)) ?? '';
  } catch {
    return '';
  }
}

export function saveSignature(userId: string | undefined, path: string) {
  if (!userId) return;
  try {
    if (path) localStorage.setItem(key(userId), path);
    else localStorage.removeItem(key(userId));
  } catch {
    /* storage blocked: it just won't be remembered */
  }
}
