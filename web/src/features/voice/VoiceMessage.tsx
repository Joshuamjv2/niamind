import { useEffect, useRef, useState } from 'react';
import { useToast } from '@/ui';
import { clock } from '@/features/journal/dates';
import { canRecord, startRecording, type Recorder, type Recording } from './recorder';
import { MicButton } from './MicButton';
import { VoicePlayer } from './VoicePlayer';

/**
 * A voice note in a chat: record, then send it, throw it away, or stop and listen to it first. It stays on the
 * phone until it's sent. While it's going, it takes the place of the message box (`onActive`).
 */
export function VoiceMessage({
  onSend,
  onActive,
}: {
  onSend: (blob: Blob, secs: number) => void;
  onActive: (active: boolean) => void;
}) {
  const say = useToast((s) => s.say);
  const rec = useRef<Recorder | null>(null);
  const [state, setState] = useState<'idle' | 'starting' | 'recording'>('idle');
  const [secs, setSecs] = useState(0);
  const [made, setMade] = useState<(Recording & { url: string }) | null>(null);
  const active = state === 'recording' || !!made;

  // oxlint-disable-next-line react/exhaustive-deps
  useEffect(() => onActive(active), [active]);
  useEffect(() => {
    if (state !== 'recording') return;
    const t0 = Date.now();
    const id = setInterval(() => setSecs(Math.round((Date.now() - t0) / 1000)), 250);
    return () => clearInterval(id);
  }, [state]);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      void rec.current?.stop();
    };
  }, []);
  useEffect(() => (made ? () => URL.revokeObjectURL(made.url) : undefined), [made]);

  const listen = (r: Recording) => {
    if (gone.current) return;
    rec.current = null;
    setState('idle');
    setMade({ ...r, url: URL.createObjectURL(r.blob) });
  };
  const start = async () => {
    if (state !== 'idle') return;
    if (!canRecord()) return say('Recording is not available on this device.');
    setState('starting');
    try {
      const r = await startRecording((done) => {
        listen(done);
        say('That was a minute, so we stopped.');
      });
      if (gone.current) return void r.stop(); // left while the phone was asking about the microphone
      rec.current = r;
      setSecs(0);
      setState('recording');
    } catch {
      setState('idle');
      say('Niamind could not use the microphone. You can allow it in your browser settings.');
    }
  };
  const stop = async () => {
    const r = rec.current;
    rec.current = null; // a second tap finds nothing to stop
    return r ? r.stop() : null;
  };
  const bin = () => {
    void stop();
    setState('idle');
    setMade(null);
  };
  const send = async () => {
    const r = made ?? (await stop());
    if (!r) return;
    setState('idle');
    setMade(null);
    onSend(r.blob, r.secs);
  };

  if (!active)
    return <MicButton label="Record a voice note" disabled={state === 'starting'} onClick={() => void start()} />;
  return (
    <div role="group" aria-label="Your voice note" className="flex min-w-0 flex-1 items-center gap-2">
      <button
        type="button"
        aria-label="Delete the voice note"
        onClick={bin}
        className="grid size-11 flex-none place-items-center rounded-full bg-transparent text-ink"
      >
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" />
        </svg>
      </button>
      <div className="min-w-0 flex-1">
        {made ? (
          <VoicePlayer voice={{ ref: 'here', secs: made.secs, url: made.url }} />
        ) : (
          <div className="flex min-h-12 items-center gap-2.5 rounded-full border-[1.5px] border-ink bg-paper py-1 pl-4 pr-1">
            <span aria-hidden="true" className="nm-rec size-3 flex-none rounded-full bg-rust" />
            <span role="timer" className="min-w-0 flex-1 font-bold tabular-nums">
              {clock(secs)}
            </span>
            <button
              type="button"
              aria-label="Stop and listen"
              onClick={() => void stop().then((r) => r && listen(r))}
              className="grid size-10 flex-none place-items-center rounded-full border-[1.5px] border-ink bg-rust text-white"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <rect x="6" y="6" width="12" height="12" rx="2.5" />
              </svg>
            </button>
          </div>
        )}
      </div>
      <button
        type="button"
        aria-label="Send the voice note"
        onClick={() => void send()}
        className="grid size-12 flex-none place-items-center rounded-full border-[1.5px] border-ink bg-teal text-lg font-bold text-white shadow-[2px_2px_0_var(--color-shadow)]"
      >
        →
      </button>
    </div>
  );
}
