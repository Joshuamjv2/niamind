import { useEffect, useRef, useState } from 'react';
import { useToast } from '@/ui';
import type { VoiceRef } from '@/data/journal/book';
import { clock } from '@/features/journal/dates';
import { canRecord, startRecording, type Recorder } from './recorder';
import { voiceTransport, type VoiceTransport } from './transport';

/** Record a voice note (up to a minute). When you stop, it is handed to the transport and you get a VoiceRef back. */
type Props = {
  /** gets a reference once the transport has kept the sound  */
  onDone?: (v: VoiceRef) => void;
  /** or take the recording itself, e.g. to upload it to a room */
  onRecorded?: (blob: Blob, secs: number) => void | Promise<unknown>;
  label?: string;
  compact?: boolean;
  /** where the sound goes: your journal (default) or the server, for things others will hear */
  transport?: VoiceTransport;
  disabled?: boolean;
  /** told when recording starts and stops, and each second in between (a chat shows it in its message box) */
  onState?: (recording: boolean, secs: number) => void;
};

export function VoiceRecorder({
  onDone,
  onRecorded,
  label = 'Record a voice note',
  compact = false,
  transport = voiceTransport,
  disabled = false,
  onState,
}: Props) {
  const say = useToast((s) => s.say);
  const [recording, setRecording] = useState(false);
  const [secs, setSecs] = useState(0);
  const [saving, setSaving] = useState(false);
  const rec = useRef<Recorder | null>(null);
  useEffect(() => {
    if (!recording) return;
    const t0 = Date.now();
    const id = setInterval(() => setSecs(Math.round((Date.now() - t0) / 1000)), 500);
    return () => clearInterval(id);
  }, [recording]);
  useEffect(() => () => void rec.current?.stop(), []);
  // oxlint-disable-next-line react/exhaustive-deps
  useEffect(() => onState?.(recording, secs), [recording, secs]);

  const finish = async (blob: Blob, length: number) => {
    rec.current = null;
    setRecording(false);
    setSaving(true);
    try {
      if (onRecorded) await onRecorded(blob, length);
      else onDone?.(await transport.send(blob, length));
    } catch {
      say('That recording could not be saved. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const toggle = async () => {
    if (recording && rec.current) {
      const r = await rec.current.stop();
      return finish(r.blob, r.secs);
    }
    if (!canRecord()) return say('Recording is not available on this device.');
    try {
      rec.current = await startRecording((r) => {
        void finish(r.blob, r.secs);
        say('That was a minute, so we stopped.');
      });
      setSecs(0);
      setRecording(true);
    } catch {
      say('Niamind could not use the microphone. You can allow it in your browser settings.');
    }
  };

  // one look everywhere you record: the round button from Home's note to self, teal with a microphone,
  // turning orange-red with a stop square while it records. Chats show the button alone.
  const size = compact ? 'size-[46px]' : 'size-[52px]';
  const button = (
    <button
      type="button"
      onClick={() => void toggle()}
      aria-label={recording ? `Stop recording, ${clock(secs)}` : label}
      aria-pressed={recording}
      disabled={saving || disabled}
      className={[
        'grid flex-none place-items-center rounded-full border-[1.5px] border-ink text-white shadow-[2px_2px_0_var(--color-shadow)] disabled:opacity-50 disabled:shadow-none',
        size,
        recording ? 'bg-rust' : 'bg-teal',
      ].join(' ')}
    >
      <svg
        width={compact ? 20 : 22}
        height={compact ? 20 : 22}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        aria-hidden="true"
      >
        {recording ? (
          <rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" stroke="none" />
        ) : (
          <>
            <rect x="9" y="3" width="6" height="12" rx="3" />
            <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
          </>
        )}
      </svg>
    </button>
  );
  if (compact) return button;
  return (
    <div className="my-1 flex items-center gap-3">
      {button}
      <span
        aria-hidden="true"
        className={['font-bold', recording ? 'text-rust-deep' : disabled ? 'text-muted' : 'text-ink'].join(' ')}
      >
        {recording ? `Recording · ${clock(secs)}` : saving ? 'Saving…' : label}
      </span>
    </div>
  );
}
