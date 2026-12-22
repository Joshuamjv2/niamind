import { create } from 'zustand';

/** Which step of keeping (or opening, or stopping) the locked copy is on screen. */
export type CopyStep = 'ask' | 'mine' | 'code' | 'spare' | 'sparelater' | 'copying' | 'open' | 'merge' | 'password' | 'nocode' | 'again' | 'see' | 'change' | 'stop';

/** `then`: what comes after the copy is ready, when it was on the way to something else. Closing the sheet forgets it. */
type Store = { step: CopyStep | null; then: (() => void) | null; go: (step: CopyStep | null, then?: () => void) => void };
export const useCopySheet = create<Store>((set, get) => ({
  step: null,
  then: null,
  go: (step, then) => set({ step, then: step ? (then ?? get().then) : null }),
}));
