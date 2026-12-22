/** Records your own voice with the microphone. The sound never leaves the device. */
export type Recording = { blob: Blob; secs: number };
export type Recorder = { stop: () => Promise<Recording> };

export const canRecord = () =>
  typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';

const MAX_SECS = 60;

export async function startRecording(onAutoStop?: (r: Recording) => void): Promise<Recorder> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const rec = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  const t0 = Date.now();
  let finish: (r: Recording) => void;
  const done = new Promise<Recording>((res) => (finish = res));
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    clearTimeout(cap);
    const r = {
      blob: new Blob(chunks, { type: rec.mimeType || 'audio/webm' }),
      secs: Math.max(1, Math.round((Date.now() - t0) / 1000)),
    };
    finish(r);
  };
  const cap = setTimeout(() => {
    if (rec.state !== 'inactive') {
      rec.stop();
      void done.then((r) => onAutoStop?.(r));
    }
  }, MAX_SECS * 1000);
  rec.start();
  return {
    stop: () => {
      if (rec.state !== 'inactive') rec.stop();
      return done;
    },
  };
}
