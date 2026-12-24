import { SPACE_CAP, errorCode, type NoReason } from '@/data/api';
import { isApiError } from '@/data/http/errors';

/** Gentle words for the things that can go wrong with spaces. */
export function spaceError(e: unknown): string {
  switch (errorCode(e)) {
    case 'space_cap':
      return `You are in ${SPACE_CAP} spaces, the most we suggest. Leave one first so each stays meaningful.`;
    case 'title_short':
      return 'Give it a name of at least 3 letters.';
    case 'name_changed':
      return 'That name isn’t waiting any more.';
    case 'ask_first':
      return 'This space is private. Ask to join first.';
    case 'title_taken':
      return 'There is already a space with that name. Try another, or join that one.';
    case 'starter':
      return 'You started this space, so you stay until it opens.';
    case 'about_short':
      return 'Tell people a bit more about it, so they know what they’re joining.';
    case 'rules_unagreed':
      return 'This space has house rules. Have a read, then join.';
    case 'space_open':
      return 'Once a space is open it holds other people’s posts, so it can’t be deleted. You can still edit it.';
    case 'not_yours':
      return 'Only the people who look after this space can change it.';
    case 'too_many_waiting':
      return 'Wait for an answer on one of yours before starting another.';
    case 'removed':
      return 'You were removed from this space.';
    case 'appealed':
      return 'You already asked. The keepers will answer.';
    case 'rate_limited':
      return 'That is a lot at once. Please wait a little and try again.';
    default:
      // the server's own words (e.g. "Nobody has that handle."), when it sent some
      return isApiError(e) && e.status > 0 && e.status < 500 && e.message
        ? e.message
        : 'That did not work. Try again in a moment.';
  }
}

/** What the team can say when it isn't a yes. */
export const NO_LINES: Record<NoReason, string> = {
  same: 'There’s one like it',
  name: 'Needs a clearer name',
  about: 'Say more about it',
  not_for_us: 'Not for Niamind',
};
