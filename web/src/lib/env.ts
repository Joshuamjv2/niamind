const e = import.meta.env;

/** Settings from VITE_* variables, read once. */
export const env = {
  /** the API. Production builds default to api.niamind.com, development to the API on this machine. */
  apiUrl: (e.VITE_API_URL || (e.PROD ? 'https://api.niamind.com' : 'http://localhost:8000')).replace(/\/+$/, ''),
  /** everything pretend, sign-in included: a demo with no server */
  useMocks: e.VITE_USE_MOCKS === 'true',
  /** app data (spaces, posts, rooms, ...) from the in-memory mock, even when sign-in is real. Tests use this. */
  mockData: e.VITE_USE_MOCKS === 'true' || e.VITE_MOCK_DATA === 'true',
  turnstileSiteKey: e.VITE_TURNSTILE_SITE_KEY || '',
  /** the public website, for the privacy policy, terms and FAQ */
  siteUrl: (e.VITE_SITE_URL || 'https://niamind.com').replace(/\/+$/, ''),
};
