import { affirmRepo, pickShown, type Affirmation, useLiveQuery } from '@/data/journal/book';
import { useJournal } from '@/data/journal/keeper';
import { useAuth } from '@/features/auth/store';
import { noteOfTheDay } from './houseNotes';

export type NoteToSelf = { note: Affirmation; pinned: boolean; own: Affirmation[] };

/**
 * The note to self on Home and in a pause: the one you pinned, or else Niamind's note of the day (a fresh order
 * each month for each account). Undefined only while your journal is still on its way.
 */
export function useNoteToSelf(): NoteToSelf | undefined {
  const coming = useJournal((s) => s.status === 'loading');
  const own = useLiveQuery(() => affirmRepo.list(), []);
  const shownId = useLiveQuery(() => affirmRepo.shownId(), []);
  const account = useAuth((s) => s.user?.id ?? 'me');
  if (own === undefined || coming) return undefined;
  const pinned = pickShown(own, shownId);
  if (pinned) return { note: pinned, pinned: true, own };
  const text = noteOfTheDay(account);
  return { note: { id: `house:${text}`, date: 0, text }, pinned: false, own };
}
