import { useAuth } from '@/features/auth/store';

/**
 * Where you were in your journal, so Home and the journal open there next time. It is forgotten after a long
 * while away (IDLE), so someone coming back after a break starts fresh. Kept on this device only.
 */
// (kept posts moved to your profile; a remembered 'kept' is simply forgotten)
export const JOURNAL_PLACES = ['notebook', 'notes', 'todo', 'album', 'line'] as const;
export type JournalPlace = (typeof JOURNAL_PLACES)[number];
export const IDLE_MS = 12 * 60 * 60_000;

const key = () => `niamind.journal.place.${useAuth.getState().user?.id ?? 'me'}`;

export function rememberPlace(place: JournalPlace, now = Date.now()): void {
  try {
    localStorage.setItem(key(), JSON.stringify({ place, at: now }));
  } catch {
    /* storage can be full or off: then we simply start fresh next time */
  }
}

export function lastPlace(now = Date.now()): JournalPlace | null {
  try {
    const raw = localStorage.getItem(key());
    if (!raw) return null;
    const { place, at } = JSON.parse(raw) as { place?: string; at?: number };
    if (typeof at !== 'number' || now - at > IDLE_MS || !JOURNAL_PLACES.includes(place as JournalPlace)) {
      localStorage.removeItem(key());
      return null;
    }
    return place as JournalPlace;
  } catch {
    return null;
  }
}
