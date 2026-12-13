import { SPACE_CAP, errorCode } from '@/data/api';

/** Gentle words for the things that can go wrong with spaces. */
export function spaceError(e: unknown): string {
  switch (errorCode(e)) {
    case 'space_cap':
      return `You are in ${SPACE_CAP} spaces, the most we suggest. Leave one first so each stays meaningful.`;
    case 'title_short':
      return 'Give it a name of at least 3 letters.';
    case 'title_taken':
      return 'There is already a space with that name. Try another, or join that one.';
    case 'starter':
      return 'You started this space, so you stay while it forms.';
    case 'too_many_forming':
      return 'Let one of your forming spaces open before starting another.';
    case 'not_available':
      return 'Invites come with the circle, in the next update.';
    case 'rate_limited':
      return 'That is a lot at once. Please wait a little and try again.';
    default:
      return 'That did not work. Try again in a moment.';
  }
}
