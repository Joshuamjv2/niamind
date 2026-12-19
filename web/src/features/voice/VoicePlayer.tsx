import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { voiceRepo, type VoiceRef } from '@/data/device/db';
import { clock } from '@/features/journal/dates';
import { PauseIcon, PlayIcon } from '@/app/shell/icons';
import { localVoiceId } from './transport';

/** Plays a voice note kept on this device, or one the server holds (it has a url). Anything else says where it is. */
export function VoicePlayer({ voice, onRemove }: { voice: VoiceRef; onRemove?: () => void }) {
  const id = localVoiceId(voice);
  const note = useLiveQuery(() => (id ? voiceRepo.get(id) : undefined), [id]);
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  // removing asks first, and the note still plays while you decide
  const [asking, setAsking] = useState(false);
  useEffect(
    () => () => {
      audio.current?.pause();
      if (audio.current?.src.startsWith('blob:')) URL.revokeObjectURL(audio.current.src);
    },
    [],
  );

  const toggle = () => {
    if (!note && !voice.url) return;
    if (playing) {
      audio.current?.pause();
      return setPlaying(false);
    }
    if (!audio.current) {
      audio.current = new Audio(voice.url ?? URL.createObjectURL(note!.blob));
      audio.current.ontimeupdate = () => setAt(audio.current?.currentTime ?? 0);
      audio.current.onended = () => {
        setPlaying(false);
        setAt(0);
      };
    }
    setPlaying(true);
    void audio.current.play()?.catch?.(() => setPlaying(false));
  };

  const here = !!note || !!voice.url;
  const pct = voice.secs ? Math.min(100, (at / voice.secs) * 100) : 0;
  return (
    <div className="flex min-h-12 items-center gap-2.5 rounded-full border-[1.5px] border-ink bg-paper py-1 pl-1 pr-3.5">
      <button type="button" disabled={!here} onClick={toggle} aria-label={here ? (playing ? 'Pause voice note' : `Play voice note, ${clock(voice.secs)}`) : 'Voice note on another device'} className="grid size-10 flex-none place-items-center rounded-full border-[1.5px] border-ink bg-teal disabled:opacity-40">
        {playing ? <PauseIcon /> : <PlayIcon />}
      </button>
      <span className="min-w-0 flex-1">
        {here ? (
          <span className="block h-1.5 overflow-hidden rounded bg-ink/15" aria-hidden="true"><span className="block h-full bg-ink" style={{ width: `${pct}%` }} /></span>
        ) : (
          <span className="nm-muted block truncate text-[13px] font-semibold">Plays on the phone that recorded it</span>
        )}
      </span>
      <span className="flex-none text-[13px] font-bold tabular-nums">{clock(playing ? at : voice.secs)}</span>
      {onRemove && !asking ? (
        <button type="button" onClick={() => setAsking(true)} className="min-h-10 flex-none bg-transparent p-0 text-[13px] font-bold text-muted underline">Remove</button>
      ) : null}
      {onRemove && asking ? (
        <span role="group" aria-label="Remove this voice note?" className="flex flex-none items-center gap-2">
          <button
            type="button"
            onClick={() => {
              audio.current?.pause();
              setPlaying(false);
              setAsking(false);
              onRemove();
            }}
            className="min-h-10 rounded-full bg-transparent px-1 text-[13px] font-bold text-rust-deep underline"
          >
            Remove it
          </button>
          <button type="button" onClick={() => setAsking(false)} className="min-h-10 bg-transparent px-1 text-[13px] font-bold text-ink">Keep</button>
        </span>
      ) : null}
    </div>
  );
}
