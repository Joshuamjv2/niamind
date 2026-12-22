/** The questions Home asks to start a page. Saved pages keep the question as their first line. */
type Moment = { label: string; prompt: string; hint: string };

const momentsFor = (aff: string): Moment[] => [
  { label: 'a blank page', prompt: 'Anything you want to put down?', hint: 'Start anywhere.' },
  {
    label: 'a silly one',
    prompt: 'If your mood were a weather forecast, what would it say?',
    hint: 'Scattered showers, clearing by evening...',
  },
  {
    label: 'a silly one',
    prompt: 'Which snack would you appoint as your emotional support animal?',
    hint: 'A very loyal biscuit, maybe.',
  },
  {
    label: 'a silly one',
    prompt: 'If your phone could only tell the truth about today, what would it say?',
    hint: 'Be as honest as the phone.',
  },
  {
    label: 'something to think about',
    prompt: 'What did you need today that you didn’t ask for?',
    hint: 'Take your time.',
  },
  {
    label: 'something to think about',
    prompt: 'What’s one small thing you’re quietly proud of?',
    hint: 'It can be tiny.',
  },
  {
    label: 'something to think about',
    prompt: 'Who would you like to hear from, and what would you want them to say?',
    hint: 'You don’t have to send it.',
  },
  {
    label: 'with your note to self',
    prompt: `Your note to self says “${aff}”. Did today agree?`,
    hint: 'Write what you notice.',
  },
];

const ASKED = new Set(
  momentsFor('')
    .map((m) => m.prompt)
    .filter((q) => !q.startsWith('Your note to self')),
);
const NOTE_TO_SELF = /^Your note to self says “.*”\. Did today agree\?$/;

/** A page saved from Home starts with the question it answered: split it off so it can show on its own. */
export function splitPrompt(text: string): { prompt: string | null; rest: string } {
  const i = text.indexOf('\n');
  const first = (i < 0 ? text : text.slice(0, i)).trim();
  if (ASKED.has(first) || NOTE_TO_SELF.test(first)) return { prompt: first, rest: i < 0 ? '' : text.slice(i + 1) };
  return { prompt: null, rest: text };
}
