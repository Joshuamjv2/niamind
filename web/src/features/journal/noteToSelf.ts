import { useLiveQuery } from 'dexie-react-hooks';
import { affirmRepo, pickShown, type Affirmation } from '@/data/device/db';
import { useAuth } from '@/features/auth/store';
import { noteOfTheDay } from './houseNotes';

export type NoteToSelf = { note: Affirmation; pinned: boolean; own: Affirmation[] };

/**
 * The note to self on Home and in a pause: the one you pinned, or else Niamind's note of the day (a fresh order
 * each month for each account). Undefined only while the device store is still opening.
 */
export function useNoteToSelf(): NoteToSelf | undefined {
  const own = useLiveQuery(() => affirmRepo.list(), []);
  const shownId = useLiveQuery(() => affirmRepo.shownId(), [], 'loading' as string | undefined);
  const account = useAuth((s) => s.user?.id ?? 'me');
  if (own === undefined || shownId === 'loading') return undefined;
  const pinned = pickShown(own, shownId);
  if (pinned) return { note: pinned, pinned: true, own };
  const text = noteOfTheDay(account);
  return { note: { id: `house:${text}`, date: 0, text }, pinned: false, own };
}
