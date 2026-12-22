import type { SendLine } from '@/data/api';

/** The ready lines that can go with a post. No words of your own: letters are for that. */
export const SEND_LINES: Record<SendLine, string> = {
  thought: 'Thought of you',
  helped: 'This helped me',
  smile: 'Made me smile',
};
