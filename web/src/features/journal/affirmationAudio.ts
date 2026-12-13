import { create } from 'zustand';
import { useToast } from '@/ui';
import type { Affirmation } from '@/data/device/db';

/** Plays an affirmation: your own recording if you made one, otherwise the phone reads it slowly. */
export const usePlayer = create<{ playingId: string | null }>(() => ({ playingId: null }));

let audio: HTMLAudioElement | null = null;
let url: string | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

export function stopAffirmation() {
  clearTimeout(timer);
  audio?.pause();
  audio = null;
  if (url) URL.revokeObjectURL(url);
  url = null;
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
  usePlayer.setState({ playingId: null });
}

export function toggleAffirmation(a: Affirmation) {
  if (usePlayer.getState().playingId === a.id) return stopAffirmation();
  stopAffirmation();
  usePlayer.setState({ playingId: a.id });
  const quietly = () => (timer = setTimeout(stopAffirmation, 12_000)); // no sound available: still give the slow moment
  try {
    if (a.voice) {
      url = URL.createObjectURL(a.voice);
      audio = new Audio(url);
      audio.onended = stopAffirmation;
      void audio.play().catch(() => {
        useToast.getState().say('Could not play the recording here.');
        stopAffirmation();
      });
    } else if (typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined') {
      const u = new SpeechSynthesisUtterance(a.text);
      u.rate = 0.75;
      u.onend = stopAffirmation;
      u.onerror = stopAffirmation;
      speechSynthesis.speak(u);
    } else quietly();
  } catch {
    quietly();
  }
}
