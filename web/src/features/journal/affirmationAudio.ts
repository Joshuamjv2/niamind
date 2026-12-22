import { create } from 'zustand';
import { useToast } from '@/ui';
import { voiceRepo, type Affirmation } from '@/data/journal/book';

/** Plays an affirmation: your own recording if you made one, otherwise the phone reads it slowly. */
export const usePlayer = create<{ playingId: string | null }>(() => ({ playingId: null }));

let audio: HTMLAudioElement | null = null;
let url: string | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let run = 0; // which press is playing, so a stop during the lead-in cancels the start

// Bluetooth earphones sleep when nothing plays and take a moment to wake, swallowing the first words.
// So before speaking, play a far-too-quiet-to-hear tone for a moment: the earphones wake on it, and the
// note starts from its first word. Speakers don't mind the short pause.
const LEAD_IN_MS = 700;
let ctx: AudioContext | null = null;

function wakeOutput(): Promise<void> {
  const AC =
    typeof window !== 'undefined'
      ? (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
      : undefined;
  if (!AC) return Promise.resolve();
  try {
    ctx ??= new AC();
    void ctx.resume();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 440;
    gain.gain.value = 0.0005; // about -66 dB: the device hears it, you don't
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (LEAD_IN_MS + 400) / 1000); // keeps sounding a little into the speech
  } catch {
    return Promise.resolve();
  }
  return new Promise((done) => setTimeout(done, LEAD_IN_MS));
}

export function stopAffirmation() {
  run++;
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
  const mine = run;
  void wakeOutput().then(() => {
    if (mine === run) play(a);
  });
}

function play(a: Affirmation) {
  const quietly = () => (timer = setTimeout(stopAffirmation, 12_000)); // no sound available: still give the slow moment
  try {
    if (a.voice) {
      const mine = run;
      const player = (audio = new Audio()); // made now, while the tap still counts: some phones insist
      player.onended = stopAffirmation;
      void (async () => {
        const sound = await voiceRepo.sound(a.voice!);
        if (mine !== run) return;
        if (!sound) throw new Error('no sound');
        player.src = url = URL.createObjectURL(sound);
        await player.play();
      })().catch(() => {
        if (mine !== run) return;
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
