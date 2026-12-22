import { useEffect } from 'react';
import { useRouter } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { qk } from '@/data/api';
import { useJournalCopy } from '@/data/journal/sync';
import { browser, isApple, onHomeScreen } from '@/data/push/browser';
import { firstTime, usePush, watchPush } from '@/data/push/push';
import { useCopySheet } from '@/features/journalCopy/copyStore';
import { usePushSheet } from './pushSteps';

/** Everything the app does about notifications while it's open and someone is signed in. */
export function usePushHere(user: string | undefined) {
  const router = useRouter();
  const qc = useQueryClient();
  useEffect(() => (user ? watchPush(user) : undefined), [user]);

  // a tapped notification opens the right place; a new one lights the bell straight away
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const heard = (e: MessageEvent<{ type?: string; url?: string }>) => {
      if (e.data?.type === 'niamind.go' && e.data.url?.startsWith('/')) router.history.push(e.data.url);
      if (e.data?.type === 'niamind.new' || e.data?.type === 'niamind.go') for (const queryKey of [qk.updates, qk.circle, qk.letters]) void qc.invalidateQueries({ queryKey });
    };
    navigator.serviceWorker.addEventListener('message', heard);
    return () => navigator.serviceWorker.removeEventListener('message', heard);
  }, [router, qc]);

  // the first time Niamind is opened from an iPhone's Home Screen: their journal, then notifications
  const { key, on } = usePush();
  const copy = useJournalCopy((s) => s.status);
  useEffect(() => {
    if (!user || !key || on || copy === 'unknown' || !isApple() || !onHomeScreen() || browser.place() !== 'ready') return;
    const hello = () => void (firstTime('home', user) && usePushSheet.getState().go('hello'));
    if (copy === 'locked' && firstTime('journal', user)) useCopySheet.getState().go('open', hello);
    else if (!useCopySheet.getState().step) hello();
  }, [user, key, on, copy]);
}
