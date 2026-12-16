/**
 * Notes to self from Niamind, for anyone who has not pinned one of their own. Each account gets its own
 * shuffle of them every month, one a day, so none comes round twice in the same month.
 */
export const HOUSE_NOTES = [
  'Small start, still a start.',
  'You don’t have to earn rest.',
  'One thing at a time is still moving.',
  'Drink some water. Then decide.',
  'It’s allowed to be a slow day.',
  'You’ve got through every hard day so far.',
  'Say the kind thing to yourself first.',
  'Done is kinder than perfect.',
  'Breathe out longer than you breathe in.',
  'Ask for help before it gets heavy.',
  'Not every thought needs an answer.',
  'Go outside, even for five minutes.',
  'You can change your mind.',
  'Your pace is a real pace.',
  'Unclench your jaw. Drop your shoulders.',
  'Today only needs today’s worries.',
  'Someone is glad you exist.',
  'Phone in the other room tonight.',
  'It’s okay to not reply straight away.',
  'Be curious before you’re critical.',
  'Rest is part of the work.',
  'You are more than how much you get done.',
  'Eat something warm.',
  'A walk counts.',
  'Let it be good enough.',
  'Say yes to the walk.',
  'You don’t have to carry it all at once.',
  'Mistakes are how you learn the shape of things.',
  'Check in with someone you miss.',
  'Notice one good thing before bed.',
  'You can start again at any minute.',
  'Feelings pass, even the loud ones.',
  'Make some room for play today.',
  'Being gentle is not the same as giving up.',
  'Tidy one small corner.',
  'You’re allowed to take up space.',
] as const;

/** A small, steady random number source: the same seed gives the same sequence on every device. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Today's note from Niamind for this account. A fresh order each month; never the same one twice in a month. */
export function noteOfTheDay(account: string, day: Date = new Date()): string {
  const order = HOUSE_NOTES.map((_, i) => i);
  const rand = seeded(hash(`${account}:${day.getFullYear()}-${day.getMonth()}`));
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return HOUSE_NOTES[order[day.getDate() - 1]!]!;
}
