import { create } from 'zustand';
import { draftRepo, type VoiceRef } from '@/data/journal/book';
import { beforeClosing } from '@/data/journal/keeper';
import { lettersToCodes } from '@/features/emoji/inBox';
import { DEFAULT_LOOK, keepLook, type Look } from './look';

type Writing = {
  writing: boolean;
  text: string;
  look: Look;
  styling: boolean;
  voice?: VoiceRef;
  /** the draft it's kept in while it's written */
  safe?: string;
};

/** The page being written in the Notebook tab. Kept here so that walking away saves it as a draft instead of losing it. */
export const useWriting = create<Writing & { set: (p: Partial<Writing>) => void }>((set) => ({
  writing: false,
  text: '',
  look: { ...DEFAULT_LOOK },
  styling: false,
  set: (p) => set(p),
}));

export const FRESH: Partial<Writing> = {
  writing: false,
  text: '',
  look: { ...DEFAULT_LOOK },
  styling: false,
  voice: undefined,
};

// As it's written it is kept as a draft, so closing the app (or a phone tidying it away) loses at most a moment.
// Saving the page, discarding it or walking away lets go of that draft.
export const SAFE_MS = 1500;
let timer: ReturnType<typeof setTimeout> | undefined;
const started = (s: Writing) => s.writing && (!!s.text.trim() || !!s.voice);
function keepSafe() {
  clearTimeout(timer);
  timer = undefined;
  const s = useWriting.getState();
  if (started(s)) s.set({ safe: draftRepo.keep(s.safe, lettersToCodes(s.text), keepLook(s.look), s.voice) });
}
useWriting.subscribe((s, was) => {
  if (s.text === was.text && s.look === was.look && s.voice === was.voice && s.writing === was.writing) return;
  clearTimeout(timer);
  timer = undefined;
  if (started(s)) timer = setTimeout(keepSafe, SAFE_MS);
  else if (s.safe) {
    void draftRepo.remove(s.safe);
    s.set({ safe: undefined });
  }
});
const going = () => timer !== undefined && keepSafe();
document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && going());
window.addEventListener('pagehide', going);

/** Walking away with half a page written keeps it as a draft instead of losing it. True when there was one. */
export function putAway(): boolean {
  const { writing, text, look, voice, set } = useWriting.getState();
  const some = writing && (!!text.trim() || !!voice);
  if (some) void draftRepo.add(lettersToCodes(text), keepLook(look), voice, true);
  set(FRESH);
  return some;
}
beforeClosing(putAway);
