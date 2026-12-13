/**
 * Where to go after signing in. Only a path inside this app is accepted: "//evil.com", "https://..." and
 * anything with odd characters fall back to home. (An open redirect after login is a classic phishing trick.)
 */
export function safeNext(value: unknown, fallback = '/'): string {
  if (typeof value !== 'string') return fallback;
  if (!value.startsWith('/') || value.startsWith('//') || value.length > 200) return fallback;
  if (/[\\\u0000-\u001f]/.test(value)) return fallback;
  if (value.startsWith('/auth/')) return fallback; // never bounce back into the sign-in screens
  return value;
}
