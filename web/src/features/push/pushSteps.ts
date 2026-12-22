import { create } from 'zustand';
import { hasWriting, useJournalCopy } from '@/data/journal/sync';
import { browser } from '@/data/push/browser';
import { firstTime, pushOn, usePush } from '@/data/push/push';
import { useCopySheet } from '@/features/journalCopy/copyStore';
import { useToast } from '@/ui';

/** letter: asked after sending one. hello: asked on the first visit from an iPhone's Home Screen. The rest are the way there. */
export type PushStep = 'letter' | 'hello' | 'journal' | 'home' | 'inapp' | 'old' | 'blocked' | 'none';
export const usePushSheet = create<{ step: PushStep | null; who: string; go: (step: PushStep | null, who?: string) => void }>((set) => ({
  step: null,
  who: '',
  go: (step, who = '') => set({ step, who }),
}));
const go = (step: PushStep | null, who?: string) => usePushSheet.getState().go(step, who);

/** "Turn on", wherever it was tapped. On an iPhone the journal comes along first, or it would look lost. */
export async function turnOn(user: string): Promise<void> {
  const say = useToast.getState().say;
  const place = browser.place();
  if (place === 'home') return bringJournal();
  if (place !== 'ready') return go(place);
  try {
    const r = await pushOn(user);
    if (r === 'blocked') return go('blocked');
    go(null);
    if (r === 'on') say('Notifications are on.');
  } catch {
    go(null);
    say('That did not work. Try again in a moment.');
  }
}

async function bringJournal() {
  const { status } = useJournalCopy.getState();
  if (status === 'on' || !(await hasWriting())) return go('home');
  if (status === 'locked') {
    // there's a copy, but this browser's writing isn't in it yet
    go(null);
    return useCopySheet.getState().go('merge', () => go('home'));
  }
  go('journal');
}

/** Once, after sealing a letter: the moment it's worth asking. */
export function offerAfterLetter(user: string | undefined, who: string) {
  const { key, on } = usePush.getState();
  if (!user || !key || on || !['ready', 'home'].includes(browser.place())) return;
  if (firstTime('letter', user)) go('letter', who);
}
