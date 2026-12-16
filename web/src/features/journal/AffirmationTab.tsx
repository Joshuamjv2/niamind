import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Button, useToast, Hint } from '@/ui';
import { affirmRepo, pickShown, type Affirmation } from '@/data/device/db';
import { PauseIcon, PlayIcon, SparkIcon } from '@/app/shell/icons';
import { clock } from './dates';
import { useNoteToSelf } from './noteToSelf';
import { toggleAffirmation, usePlayer } from './affirmationAudio';
import { canRecord, startRecording, type Recorder } from '@/features/voice/recorder';
import { RemoveButton } from './RemoveButton';

/** Write as many as you like and pin one to Home, or let Niamind bring a new one each day. Say yours in your own voice. */
export function AffirmationTab() {
  const say = useToast((s) => s.say);
  const list = useLiveQuery(() => affirmRepo.list(), [], [] as Affirmation[]);
  const shownId = useLiveQuery(() => affirmRepo.shownId(), []);
  const playingId = usePlayer((s) => s.playingId);
  const [text, setText] = useState('');
  const [recording, setRecording] = useState(false);
  const rec = useRef<Recorder | null>(null);
  const shown = pickShown(list, shownId);
  const today = useNoteToSelf();

  const add = async () => {
    if (!text.trim()) return;
    const first = list.length === 0;
    await affirmRepo.add(text);
    setText('');
    say(first ? 'Added, and it’s on your Home now.' : 'Added. Tap the circle beside it to put it on Home.');
  };

  const record = async () => {
    if (!shown) return;
    if (recording && rec.current) {
      const r = await rec.current.stop();
      rec.current = null;
      setRecording(false);
      await affirmRepo.setVoice(shown.id, r.blob, r.secs);
      say('Your voice is saved on this device.');
      return;
    }
    if (!canRecord()) return say('Recording is not available on this device.');
    try {
      const target = shown.id;
      rec.current = await startRecording(async (r) => {
        rec.current = null;
        setRecording(false);
        await affirmRepo.setVoice(target, r.blob, r.secs);
        say('That was a minute, so we stopped. Your voice is saved.');
      });
      setRecording(true);
    } catch {
      say('Niamind could not use the microphone. You can allow it in your browser settings.');
    }
  };

  return (
    <div>
      <div className="flex items-center gap-2.5">
        <SparkIcon size={30} />
        <h2 className="m-0 font-display text-[22px] font-bold tracking-tight">Notes to self</h2>
      </div>
      <Hint id="notes-to-self" className="nm-muted mb-3 mt-1 text-[15px] leading-snug">Write as many as you like and pin one to your Home. Or let Niamind bring you a new one each day.</Hint>
      <div>
        <div className="nm-line flex items-center gap-1 py-2">
          <button
            type="button"
            aria-label={shown ? 'A new one from Niamind each day' : 'Showing on Home: a new one from Niamind each day'}
            aria-pressed={!shown}
            onClick={async () => {
              await affirmRepo.setShown(null);
              if (shown) say('Niamind will bring you a new one each day.');
            }}
            className="grid size-11 flex-none place-items-center bg-transparent"
          >
            <span className="grid size-6 place-items-center rounded-full border-[1.5px] border-ink bg-paper">
              <span className="block size-3 rounded-full" style={{ background: !shown ? 'var(--color-mustard)' : 'var(--color-paper)' }} />
            </span>
          </button>
          <div className="min-w-0 flex-1">
            <p className="m-0 text-[15px] font-bold">A new one from Niamind each day</p>
            <p className="nm-muted m-0 mt-0.5 text-[13px]">{!shown ? `Showing on Home · today: “${today?.note.text ?? ''}”` : 'Never the same one twice in a month.'}</p>
          </div>
        </div>
        {list.map((a) => {
          const isShown = a.id === shown?.id;
          const on = playingId === a.id;
          return (
            <div key={a.id} className="nm-line flex items-center gap-1 py-2">
              <button
                type="button"
                aria-label={isShown ? 'Showing on Home' : `Show this one: ${a.text}`}
                aria-pressed={isShown}
                onClick={async () => {
                  await affirmRepo.setShown(a.id);
                  if (!isShown) say('That one is on your Home now.');
                }}
                className="grid size-11 flex-none place-items-center bg-transparent"
              >
                <span className="grid size-6 place-items-center rounded-full border-[1.5px] border-ink bg-paper">
                  <span className="block size-3 rounded-full" style={{ background: isShown ? 'var(--color-mustard)' : 'var(--color-paper)' }} />
                </span>
              </button>
              <div className="min-w-0 flex-1">
                <p className="m-0 font-hand text-2xl font-semibold leading-none">{a.text}</p>
                {isShown ? <p className="nm-muted m-0 mt-0.5 text-xs font-bold">Showing on Home</p> : null}
              </div>
              <button type="button" aria-label={on ? 'Pause' : `Play: ${a.text}`} onClick={() => toggleAffirmation(a)} className="grid size-11 flex-none place-items-center rounded-full border-[1.5px] border-ink bg-teal">
                {on ? <PauseIcon /> : <PlayIcon />}
              </button>
              <RemoveButton
                label="Remove note"
                onClick={() => void affirmRepo.remove(a.id)}
              />
            </div>
          );
        })}
      </div>
      <form
        className="mt-4 flex gap-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <input className="nm-field min-w-0 flex-1" aria-label="New note to self" placeholder="Write a new one" value={text} onChange={(e) => setText(e.target.value)} />
        <Button type="submit" disabled={!text.trim()} className="px-5">Add</Button>
      </form>

      <div className="mt-5 rounded-2xl border-2 border-dashed border-ink px-4 py-3.5">
        <p className="m-0 text-base font-bold">Say it in your own voice</p>
        <p className="nm-muted mb-2.5 mt-1 text-sm">{shown ? 'Record the one that’s showing. It stays on your device and plays from Home.' : 'Pin one of yours first, then record it. It stays on your device and plays from Home.'}</p>
        <Button disabled={!shown} onClick={() => void record()}>{recording ? 'Stop recording' : shown?.voice ? 'Record again' : 'Record'}</Button>
        {shown?.voice ? (
          <p className="m-0 mt-2.5 flex items-center gap-3 text-sm font-bold">
            Your voice is saved. {clock(shown.voiceSecs ?? 0)}
            <button type="button" onClick={() => affirmRepo.setVoice(shown.id, undefined)} className="min-h-11 bg-transparent p-0 font-semibold text-muted underline">Remove recording</button>
          </p>
        ) : null}
      </div>
    </div>
  );
}
