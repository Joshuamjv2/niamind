import { create } from 'zustand';
import { useOldPages } from '@/data/journal/moving';
import { browser } from '@/data/push/browser';
import { firstTime, pushOn, usePush } from '@/data/push/push';
import { useMoveSheet } from '@/features/journal/MoveJournal';
import { useToast } from '@/ui';

/** letter: asked after sending one. hello: asked on the first visit from an iPhone's Home Screen. The rest are the way there. */
export type PushStep = 'letter' | 'hello' | 'home' | 'inapp' | 'old' | 'blocked' | 'none';
export const usePushSheet = create<{
  step: PushStep | null;
  who: string;
  go: (step: PushStep | null, who?: string) => void;
}>((set) => ({
  step: null,
  who: '',
  go: (step, who = '') => set({ step, who }),
}));
const go = (step: PushStep | null, who?: string) => usePushSheet.getState().go(step, who);

/** "Turn on", wherever it was tapped. On an iPhone, pages still on this phone move to the account first: the Home Screen app can't see them. */
export async function turnOn(user: string): Promise<void> {
  const say = useToast.getState().say;
  const place = browser.place();
  if (place === 'home') {
    if (!useOldPages.getState().found?.sure) return go('home');
    go(null);
    return useMoveSheet.getState().go('pages', () => go('home'));
  }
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

/** Once, after sealing a letter: the moment it's worth asking. */
export function offerAfterLetter(user: string | undefined, who: string) {
  const { key, on } = usePush.getState();
  if (!user || !key || on || !['ready', 'home'].includes(browser.place())) return;
  if (firstTime('letter', user)) go('letter', who);
}
