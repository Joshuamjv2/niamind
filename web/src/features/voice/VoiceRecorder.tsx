import { useEffect, useRef, useState } from 'react';
import { useToast } from '@/ui';
import type { VoiceRef } from '@/data/device/db';
import { clock } from '@/features/journal/dates';
import { canRecord, startRecording, type Recorder } from './recorder';
import { voiceTransport, type VoiceTransport } from './transport';

/** Record a voice note (up to a minute). When you stop, it is handed to the transport and you get a VoiceRef back. */
type Props = {
  /** gets a reference once the transport has kept the sound (on this device today) */
  onDone?: (v: VoiceRef) => void;
  /** or take the recording itself, e.g. to upload it to a room */
  onRecorded?: (blob: Blob, secs: number) => void | Promise<unknown>;
  label?: string;
  compact?: boolean;
  /** where the sound goes: this device (default) or the server, for things others will hear */
  transport?: VoiceTransport;
};

export function VoiceRecorder({ onDone, onRecorded, label = 'Record a voice note', compact = false, transport = voiceTransport }: Props) {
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

  const finish = async (blob: Blob, length: number) => {
    rec.current = null;
    setRecording(false);
    if (onRecorded) await onRecorded(blob, length);
    else {
      setSaving(true);
      try {
        onDone?.(await transport.send(blob, length));
      } catch {
        say('That recording could not be saved. Try again.');
      } finally {
        setSaving(false);
      }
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

  return (
    <button
      type="button"
      onClick={() => void toggle()}
      aria-label={recording ? `Stop recording, ${clock(secs)}` : label}
      aria-pressed={recording}
      disabled={saving}
      className={[
        'inline-flex min-h-11 flex-none items-center justify-center gap-2 rounded-full border-[1.5px] border-ink font-bold',
        compact ? 'w-12 px-0' : 'px-4 text-[15px]',
        recording ? 'bg-rust text-white' : 'bg-paper text-ink',
        'disabled:opacity-60',
      ].join(' ')}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
        {recording ? <rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" /> : <><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></>}
      </svg>
      {compact ? null : <span>{recording ? `Stop · ${clock(secs)}` : saving ? 'Saving…' : label}</span>}
    </button>
  );
}
