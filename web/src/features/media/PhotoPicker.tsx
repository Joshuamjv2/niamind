import { useId, useRef, useState } from 'react';
import { Button } from '@/ui';
import { Photo } from './Photo';
import { useUploadPhoto } from './useUploadPhoto';
import type { Media } from '@/data/api/dto';

const STAGE: Record<string, string> = { preparing: 'Getting your photo ready…', uploading: 'Sending…', processing: 'Making it lovely…' };

/** Choose a photo, add an optional description, watch it upload. Hands the finished photo to `onReady`. */
export function PhotoPicker({ onReady }: { onReady?: (m: Media) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const altId = useId();
  const [alt, setAlt] = useState('');
  const { state, start, cancel, reset, limits } = useUploadPhoto();

  async function chosen(file: File | undefined) {
    if (!file) return;
    const m = await start(file, alt.trim() || undefined);
    if (m) onReady?.(m);
    if (input.current) input.current.value = '';
  }

  if (state.status === 'done') {
    return (
      <div>
        <Photo media={state.media} sizes="(min-width: 480px) 480px, 100vw" />
        <Button variant="quiet" className="mt-2" onClick={reset}>
          Choose a different photo
        </Button>
      </div>
    );
  }

  const working = state.status === 'working';
  return (
    <div>
      <label htmlFor={altId} className="mb-1 block text-[15px] font-bold">
        Describe it for people who cannot see it (optional)
      </label>
      <input id={altId} value={alt} maxLength={500} onChange={(e) => setAlt(e.target.value)} className="min-h-12 w-full rounded-2xl border-[1.5px] border-ink bg-paper px-4 text-base" />
      <input ref={input} type="file" accept={(limits?.content_types ?? ['image/jpeg', 'image/png', 'image/webp', 'image/heic']).join(',')} className="sr-only" aria-label="Choose a photo" tabIndex={-1} onChange={(e) => void chosen(e.target.files?.[0])} />
      <div className="mt-3 flex items-center gap-3">
        <Button variant="secondary" disabled={working || !limits} onClick={() => input.current?.click()}>
          Add a photo
        </Button>
        {working ? (
          <Button variant="quiet" onClick={cancel}>
            Cancel
          </Button>
        ) : null}
      </div>
      {working ? (
        <div className="mt-3" role="status">
          <p className="m-0 text-sm font-semibold">{STAGE[state.progress.stage]}</p>
          {state.progress.stage === 'uploading' ? <progress className="mt-1 h-3 w-full accent-teal" value={state.progress.percent} max={100} aria-label="Upload progress" /> : null}
        </div>
      ) : null}
      {state.status === 'error' ? (
        <p role="alert" className="m-0 mt-3 text-sm font-semibold text-rust">
          {state.message}
        </p>
      ) : null}
    </div>
  );
}
