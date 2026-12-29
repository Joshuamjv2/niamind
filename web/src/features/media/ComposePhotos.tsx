import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { mediaApi } from '@/data/api/media';
import type { PostPhoto } from '@/data/api/types';
import { describeError } from '@/features/auth/messages';
import { Photo } from './Photo';
import { uploadPhoto } from './upload';

type Sending = { key: string; name: string; percent: number; stage: string };

/**
 * Photos for a post: pick one or several, watch them go up, take any back out.
 * The photo is uploaded the moment it is picked, so posting itself is instant.
 * Calls `onBusy(true)` while anything is still uploading, so the Post button can wait.
 */
export function ComposePhotos<T extends PostPhoto>({
  value,
  onChange,
  onBusy,
  max: most,
  kept,
  what = 'post',
  openNow = false,
  bar,
}: {
  value: T[];
  onChange: (m: T[]) => void;
  onBusy: (busy: boolean) => void;
  /** at most this many (a post's limit comes from the server) */
  max?: number;
  /** photos already saved somewhere: taking one out only drops it from the list, it is not deleted yet */
  kept?: ReadonlySet<string>;
  what?: 'post' | 'space';
  /** open the phone's photo picker straight away (they tapped "Photo" to get here) */
  openNow?: boolean;
  /** the line its button sits on, just above the photos; without one it's a button of its own */
  bar?: (button: ReactNode) => ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const ctl = useRef<AbortController | null>(null);
  const latest = useRef(value);
  latest.current = value;
  const limits = useQuery({
    queryKey: ['media', 'limits'],
    queryFn: mediaApi.limits,
    staleTime: 10 * 60_000,
    retry: 1,
  });
  const [sending, setSending] = useState<Sending[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [describing, setDescribing] = useState<string | null>(null); // the photo whose description is open
  const max = most ?? limits.data?.max_per_post ?? 4;
  const room = max - value.length - sending.length;

  useEffect(() => onBusy(sending.length > 0), [sending.length, onBusy]);
  const opened = useRef(false);
  useEffect(() => {
    if (!openNow || opened.current) return;
    opened.current = true;
    input.current?.click();
  }, [openNow]);
  useEffect(() => () => ctl.current?.abort(), []);

  async function picked(files: File[]) {
    if (input.current) input.current.value = '';
    if (!limits.data) {
      setProblem('Photos are not available right now. Please try again in a moment.');
      return;
    }
    setProblem(files.length > room ? `A ${what} can have up to ${max} photos.` : null);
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
          onProgress: (p) =>
            setSending((s) => s.map((x) => (x.key === key ? { ...x, percent: p.percent, stage: p.stage } : x))),
        });
        latest.current = [...latest.current, m as unknown as T]; // an upload is a full Media, so it fits any T; two can finish before the next render
        onChange(latest.current);
      } catch (e) {
        if (!c.signal.aborted) setProblem(describeError(e));
      } finally {
        setSending((s) => s.filter((x) => x.key !== key));
      }
    }
  }

  function remove(m: T) {
    latest.current = latest.current.filter((x) => x.id !== m.id);
    onChange(latest.current);
    if (kept?.has(m.id)) return; // the server lets it go when the change is saved
    void mediaApi.remove(m.id).catch(() => undefined); // an unused photo is also cleared up by the server within a day
  }

  return (
    <div className={bar ? undefined : 'mt-3'}>
      {bar?.(
        <button
          type="button"
          aria-label="Photos"
          disabled={room <= 0 || limits.isError}
          onClick={() => input.current?.click()}
          className="grid size-11 flex-none place-items-center rounded-full bg-transparent text-ink disabled:opacity-40"
        >
          <PictureIcon size={24} />
        </button>,
      )}
      {value.length || sending.length ? (
        <ul
          className="m-0 mb-2.5 grid list-none grid-cols-4 gap-2 p-0"
          aria-label={what === 'post' ? 'Photos in this post' : 'Photos of this space'}
        >
          {value.map((m, i) => (
            <li key={m.id} className="relative">
              <Photo media={m} ratio="1 / 1" frameless rounded="rounded-xl" sizes="96px" eager />
              <button
                type="button"
                onClick={() => setDescribing(describing === m.id ? null : m.id)}
                aria-expanded={describing === m.id}
                aria-label={
                  m.alt_text
                    ? `Photo ${i + 1} description: ${m.alt_text}. Change it`
                    : `Add a description to photo ${i + 1}, for people who can’t see it`
                }
                className={[
                  'absolute bottom-1 left-1 min-h-7 rounded-full px-2 text-[11px] font-extrabold leading-none',
                  m.alt_text ? 'bg-teal text-white' : 'bg-ink/80 text-paper',
                ].join(' ')}
              >
                {m.alt_text ? 'ALT ✓' : 'ALT'}
              </button>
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
            <li
              key={s.key}
              role="status"
              aria-label={`Adding ${s.name}`}
              className="grid aspect-square place-items-center rounded-xl border-[1.5px] border-dashed border-line bg-cream text-center"
            >
              <span className="text-[12px] font-bold text-muted">
                {s.stage === 'uploading' ? `${s.percent}%` : s.stage === 'processing' ? 'Almost…' : 'Getting ready…'}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {describing ? (
        <Describe
          key={describing}
          photo={value.find((m) => m.id === describing)}
          n={value.findIndex((m) => m.id === describing) + 1}
          onDone={(alt) => {
            if (alt !== undefined) {
              latest.current = latest.current.map((x) => (x.id === describing ? { ...x, alt_text: alt } : x));
              onChange(latest.current);
            }
            setDescribing(null);
          }}
        />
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
      {bar ? null : (
        <button
          type="button"
          disabled={room <= 0 || limits.isError}
          onClick={() => input.current?.click()}
          className="flex min-h-11 items-center gap-2 rounded-full border-[1.5px] border-ink bg-paper px-4 text-[15px] font-bold text-ink disabled:opacity-50"
        >
          <PictureIcon size={18} />
          {value.length ? 'Add more' : 'Photos'}
        </button>
      )}
      {limits.isError ? <p className="nm-muted m-0 mt-2 text-[13px]">Photos are switched off for now.</p> : null}
      {problem ? (
        <p role="alert" className="m-0 mt-2 text-sm font-semibold text-rust">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

const PictureIcon = ({ size }: { size: number }) => (
  <svg
    aria-hidden="true"
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <rect x="3" y="5" width="18" height="14" rx="3" />
    <circle cx="9" cy="10" r="1.6" />
    <path d="m21 16-5-5-9 8" />
  </svg>
);

/** Say what a photo shows, for people using a screen reader. Saved on the photo straight away. */
function Describe({
  photo,
  n,
  onDone,
}: {
  photo: PostPhoto | undefined;
  n: number;
  onDone: (alt?: string | null) => void;
}) {
  const [text, setText] = useState(photo?.alt_text ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!photo) return null;
  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const m = await mediaApi.describe(photo.id, text.trim() || null);
      onDone(m.alt_text);
    } catch (e) {
      setProblem(describeError(e));
      setBusy(false);
    }
  };
  return (
    <div className="mb-2.5 rounded-2xl border-[1.5px] border-ink bg-paper p-3">
      <label className="block text-[14px] font-bold" htmlFor={`alt-${photo.id}`}>
        Describe photo {n} for people who can’t see it
      </label>
      <textarea
        id={`alt-${photo.id}`}
        className="nm-field mt-1.5 resize-none text-base md:text-[15px]"
        rows={2}
        maxLength={500}
        placeholder="Two mugs of tea on a sunny windowsill"
        value={text}
        onChange={(e) => setText(e.target.value)}
        autoFocus
      />
      {problem ? (
        <p role="alert" className="m-0 mt-1.5 text-sm font-semibold text-rust">
          {problem}
        </p>
      ) : null}
      <div className="mt-4 flex gap-2.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => void save()}
          className="min-h-11 rounded-full border-[1.5px] border-ink bg-teal px-4 text-[14px] font-bold text-white"
        >
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button
          type="button"
          onClick={() => onDone()}
          className="min-h-11 bg-transparent px-2 text-[14px] font-semibold text-muted"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
