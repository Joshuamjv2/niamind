import { useEffect, useRef, useState } from 'react';
import { useToast } from '@/ui';
import type { VoiceRef } from '@/data/journal/book';
import { clock } from '@/features/journal/dates';
import { MicButton } from './MicButton';
import { canRecord, startRecording, type Recorder } from './recorder';
import { voiceTransport, type VoiceTransport } from './transport';

/** Record a voice note (up to a minute). When you stop, it is handed to the transport and you get a VoiceRef back. */
type Props = {
  /** gets a reference once the transport has kept the sound  */
  onDone?: (v: VoiceRef) => void;
  /** or take the recording itself */
  onRecorded?: (blob: Blob, secs: number) => void | Promise<unknown>;
  label?: string;
  /** where the sound goes: your journal (default) or the server, for things others will hear */
  transport?: VoiceTransport;
  disabled?: boolean;
};

export function VoiceRecorder({
  onDone,
  onRecorded,
  label = 'Record a voice note',
  transport = voiceTransport,
  disabled = false,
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

  return (
    <div className="my-1 flex items-center gap-3">
      <MicButton
        small={false}
        label={recording ? `Stop recording, ${clock(secs)}` : label}
        recording={recording}
        disabled={saving || disabled}
        onClick={() => void toggle()}
      />
      <span
        aria-hidden="true"
        className={['font-bold', recording ? 'text-rust-deep' : disabled ? 'text-muted' : 'text-ink'].join(' ')}
      >
        {recording ? `Recording · ${clock(secs)}` : saving ? 'Saving…' : label}
      </span>
    </div>
  );
}
