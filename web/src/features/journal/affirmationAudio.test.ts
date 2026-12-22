import { stopAffirmation, toggleAffirmation, usePlayer } from './affirmationAudio';

describe('playing a note to self', () => {
  const spoken: string[] = [];
  let tones = 0;
  beforeEach(() => {
    vi.useFakeTimers();
    spoken.length = 0;
    tones = 0;
    class Utterance {
      rate = 1;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(public text: string) {}
    }
    vi.stubGlobal('SpeechSynthesisUtterance', Utterance);
    vi.stubGlobal('speechSynthesis', { speak: (u: Utterance) => spoken.push(u.text), cancel: () => undefined });
    class Ctx {
      currentTime = 0;
      destination = {};
      resume() {
        return Promise.resolve();
      }
      createOscillator() {
        return {
          frequency: { value: 0 },
          connect: (g: unknown) => g,
          start: () => {
            tones++;
          },
          stop: () => undefined,
        };
      }
      createGain() {
        return { gain: { value: 1 }, connect: (d: unknown) => d };
      }
    }
    vi.stubGlobal('AudioContext', Ctx);
  });
  afterEach(() => {
    stopAffirmation();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('wakes earphones with a silent lead-in, then speaks from the first word', async () => {
    toggleAffirmation({ id: 'a', date: 0, text: 'Small start, still a start.' });
    expect(usePlayer.getState().playingId).toBe('a');
    expect(tones).toBe(1);
    expect(spoken).toEqual([]); // not yet: the earphones are waking
    await vi.advanceTimersByTimeAsync(700);
    expect(spoken).toEqual(['Small start, still a start.']);
  });

  it('a stop during the lead-in means it never starts', async () => {
    toggleAffirmation({ id: 'a', date: 0, text: 'Hello' });
    toggleAffirmation({ id: 'a', date: 0, text: 'Hello' }); // pressed again: stop
    await vi.advanceTimersByTimeAsync(1000);
    expect(spoken).toEqual([]);
    expect(usePlayer.getState().playingId).toBeNull();
  });
});
