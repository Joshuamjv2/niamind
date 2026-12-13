/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Where the API lives. Default http://localhost:8000 */
  readonly VITE_API_URL?: string;
  /** "true" = no server: sign-in is skipped and everything uses the built-in sample data */
  readonly VITE_USE_MOCKS?: string;
  readonly VITE_MOCK_DATA?: string;
  /** Cloudflare Turnstile site key (public). Leave empty to skip the bot check in development. */
  readonly VITE_TURNSTILE_SITE_KEY?: string;
  readonly VITE_MEMORY_HISTORY?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
