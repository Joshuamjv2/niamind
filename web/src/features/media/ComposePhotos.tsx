import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { mediaApi } from '@/data/api/media';
import type { Media } from '@/data/api/dto';
import { describeError } from '@/features/auth/messages';
import { Photo } from './Photo';
import { uploadPhoto } from './upload';

type Sending = { key: string; name: string; percent: number; stage: string };

/**
 * Photos for a post: pick one or several, watch them go up, take any back out.
 * The photo is uploaded the moment it is picked, so posting itself is instant.
 * Calls `onBusy(true)` while anything is still uploading, so the Post button can wait.
 */
export function ComposePhotos({ value, onChange, onBusy }: { value: Media[]; onChange: (m: Media[]) => void; onBusy: (busy: boolean) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const ctl = useRef<AbortController | null>(null);
  const latest = useRef(value);
  latest.current = value;
  const limits = useQuery({ queryKey: ['media', 'limits'], queryFn: mediaApi.limits, staleTime: 10 * 60_000, retry: 1 });
  const [sending, setSending] = useState<Sending[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const max = limits.data?.max_per_post ?? 4;
  const room = max - value.length - sending.length;

  useEffect(() => onBusy(sending.length > 0), [sending.length, onBusy]);
  useEffect(() => () => ctl.current?.abort(), []);

  async function picked(files: File[]) {
    if (input.current) input.current.value = '';
    if (!limits.data) {
      setProblem('Photos are not available right now. Please try again in a moment.');
      return;
    }
    setProblem(files.length > room ? `A post can have up to ${max} photos.` : null);
    const batch = files.slice(0, Math.max(0, room)).map((f, i) => ({ file: f, key: `${Date.now()}-${i}` }));
    if (!batch.length) return;
    setSending((s) => [...s, ...batch.map((b) => ({ key: b.key, name: b.file.name, percent: 0, stage: 'preparing' }))]);
    const c = (ctl.current ??= new AbortController());
    // one at a time: kinder to a phone on a slow connection
    for (const { file, key } of batch) {
      try {
        const m = await uploadPhoto(file, {
          limits: limits.data,
          signal: c.signal,
          onProgress: (p) => setSending((s) => s.map((x) => (x.key === key ? { ...x, percent: p.percent, stage: p.stage } : x))),
        });
        latest.current = [...latest.current, m]; // two can finish before the next render
        onChange(latest.current);
      } catch (e) {
        if (!c.signal.aborted) setProblem(describeError(e));
      } finally {
        setSending((s) => s.filter((x) => x.key !== key));
      }
    }
  }

  function remove(m: Media) {
    latest.current = latest.current.filter((x) => x.id !== m.id);
    onChange(latest.current);
    void mediaApi.remove(m.id).catch(() => undefined); // an unused photo is also cleared up by the server within a day
  }

  return (
    <div className="mt-3">
      {value.length || sending.length ? (
        <ul className="m-0 mb-2.5 grid list-none grid-cols-4 gap-2 p-0" aria-label="Photos in this post">
          {value.map((m, i) => (
            <li key={m.id} className="relative">
              <Photo media={m} ratio="1 / 1" frameless rounded="rounded-xl" sizes="96px" eager />
              <button
                type="button"
                onClick={() => remove(m)}
                aria-label={`Remove photo ${i + 1}`}
                className="absolute right-1 top-1 grid size-7 place-items-center rounded-full bg-ink/80 text-[15px] font-bold leading-none text-paper"
              >
                ×
              </button>
            </li>
          ))}
          {sending.map((s) => (
            <li key={s.key} role="status" aria-label={`Adding ${s.name}`} className="grid aspect-square place-items-center rounded-xl border-[1.5px] border-dashed border-line bg-cream text-center">
              <span className="text-[12px] font-bold text-muted">{s.stage === 'uploading' ? `${s.percent}%` : s.stage === 'processing' ? 'Almost…' : 'Getting ready…'}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <input
        ref={input}
        type="file"
        multiple
        accept={(limits.data?.content_types ?? ['image/jpeg', 'image/png', 'image/webp', 'image/heic']).join(',')}
        className="sr-only"
        aria-label="Choose photos"
        tabIndex={-1}
        onChange={(e) => void picked([...(e.target.files ?? [])])}
      />
      <button
        type="button"
        disabled={room <= 0 || limits.isError}
        onClick={() => input.current?.click()}
        className="flex min-h-11 items-center gap-2 rounded-full border-[1.5px] border-ink bg-paper px-4 text-[15px] font-bold text-ink disabled:opacity-50"
      >
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="5" width="18" height="14" rx="3" />
          <circle cx="9" cy="10" r="1.6" />
          <path d="m21 16-5-5-9 8" />
        </svg>
        {value.length ? 'Add more' : 'Photos'}
      </button>
      {limits.isError ? <p className="nm-muted m-0 mt-2 text-[13px]">Photos are switched off for now.</p> : null}
      {problem ? (
        <p role="alert" className="m-0 mt-2 text-sm font-semibold text-rust">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
