import { create } from 'zustand';
import { useJournal } from '@/data/journal/keeper';

/** choose: a first lock. change: another one. menu: what to do with the one you have. open: type it to get in. */
export type LockStep = 'choose' | 'change' | 'menu' | 'open' | 'forgot' | 'code';
export const useLockSheet = create<{ step: LockStep | null; go: (step: LockStep | null) => void }>((set) => ({
  step: null,
  go: (step) => set({ step }),
}));

/** Before putting something in the journal from elsewhere: if it's locked, ask for the lock and say so. */
export function needsOpening(): boolean {
  if (useJournal.getState().status !== 'locked') return false;
  useLockSheet.getState().go('open');
  return true;
}
