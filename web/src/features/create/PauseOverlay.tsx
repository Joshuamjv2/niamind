import { useEffect, useRef, useState } from 'react';
import { useNoteToSelf } from '@/features/journal/noteToSelf';
import { clock } from '@/features/journal/dates';
import { useCreate } from './createStore';

/**
 * One quiet minute, as in the design: the circle grows as you breathe in (4 seconds) and shrinks as you
 * breathe out (4 seconds), with your affirmation underneath. It covers everything, and Escape or "I'm done" ends it.
 */
export function PauseOverlay() {
  const { pausing, endPause } = useCreate();
  const ref = useRef<HTMLDialogElement>(null);
  const openRef = useRef(pausing);
  openRef.current = pausing;
  const [secs, setSecs] = useState(0);
  const line = useNoteToSelf()?.note.text;

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (pausing && !d.open) d.showModal();
    if (!pausing && d.open) d.close();
    if (!pausing) return;
    setSecs(0);
    const t0 = Date.now();
    const id = setInterval(() => setSecs(Math.floor((Date.now() - t0) / 1000)), 250);
    return () => clearInterval(id);
  }, [pausing]);

  const breathingIn = secs % 8 < 4;
  const left = Math.max(0, 60 - secs);
  return (
    <dialog
      ref={ref}
      aria-label="One quiet minute"
      onClose={() => {
        if (openRef.current) endPause();
      }}
      className="m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto border-0 p-0 backdrop:bg-black/60 open:flex"
      style={{ background: '#1B2240', color: '#FCF4E7' }}
    >
      {/* short screens: the circle and the gaps shrink with the height, and anything left over scrolls */}
      {pausing ? (
        <div className="m-auto flex w-full max-w-md flex-col items-center justify-center gap-[clamp(0.75rem,3dvh,1.75rem)] px-6 py-6 text-center">
          <p className="m-0 font-hand text-[34px] font-semibold" style={{ color: '#F5C242' }}>
            one quiet minute
          </p>
          <div className="grid size-[clamp(8rem,30dvh,15rem)] flex-none place-items-center" aria-hidden="true">
            <div
              className="nm-breathe size-full rounded-full border-[3px]"
              style={{ borderColor: '#FCF4E7', background: '#1C8174' }}
            />
          </div>
          <p className="m-0 text-2xl font-bold" aria-live="polite">
            {breathingIn ? 'Breathe in' : 'Breathe out'}
          </p>
          <p className="m-0 max-w-[280px] text-lg leading-normal opacity-90">
            Breathe in as the circle grows. Out as it shrinks.
          </p>
          {line ? (
            <p className="m-0 max-w-[300px] font-hand text-[30px] leading-tight" style={{ color: '#F5C242' }}>
              {line}
            </p>
          ) : null}
          <p className="m-0 text-sm font-bold tabular-nums opacity-75">
            {left > 0 ? `${clock(left)} left` : 'That was a minute. Stay as long as you like.'}
          </p>
          <button
            type="button"
            onClick={endPause}
            className="min-h-[52px] rounded-full border-2 px-8 text-[17px] font-bold"
            style={{ borderColor: '#FCF4E7', color: '#FCF4E7', background: 'transparent' }}
          >
            I’m done
          </button>
        </div>
      ) : null}
    </dialog>
  );
}
