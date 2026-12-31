/** What has a page of its own in Settings. */
export const SETTINGS_PARTS = {
  look: 'Look and feel',
  journal: 'Your journal',
  notifications: 'Notifications',
  blocked: 'Blocked people',
  password: 'Password',
} as const;
export type SettingsPart = keyof typeof SETTINGS_PARTS;
export const isSettingsPart = (v: unknown): v is SettingsPart => typeof v === 'string' && v in SETTINGS_PARTS;
