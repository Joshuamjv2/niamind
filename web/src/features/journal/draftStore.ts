import { create } from 'zustand';
import { draftRepo, type VoiceRef } from '@/data/journal/book';
import { beforeClosing } from '@/data/journal/keeper';
import { lettersToCodes } from '@/features/emoji/inBox';
import { DEFAULT_LOOK, keepLook, type Look } from './look';

type Writing = { writing: boolean; text: string; look: Look; styling: boolean; voice?: VoiceRef };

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

/** Walking away with half a page written keeps it as a draft instead of losing it. True when there was one. */
export function putAway(): boolean {
  const { writing, text, look, voice, set } = useWriting.getState();
  const some = writing && (!!text.trim() || !!voice);
  if (some) void draftRepo.add(lettersToCodes(text), keepLook(look), voice, true);
  set(FRESH);
  return some;
}
beforeClosing(putAway);
