import { create } from 'zustand';
import { DEFAULT_LOOK, type Look } from './look';
import type { VoiceRef } from '@/data/device/db';

type Writing = { writing: boolean; text: string; look: Look; styling: boolean; voice?: VoiceRef };

/** The page being written in the Notebook tab. Kept here so that walking away saves it as a draft instead of losing it. */
export const useWriting = create<Writing & { set: (p: Partial<Writing>) => void }>((set) => ({
  writing: false,
  text: '',
  look: { ...DEFAULT_LOOK },
  styling: false,
  set: (p) => set(p),
}));

export const FRESH: Partial<Writing> = { writing: false, text: '', look: { ...DEFAULT_LOOK }, styling: false, voice: undefined };
