import { TopicPicker } from '@/features/interests/TopicPicker';
import { useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  SPACE_ABOUT_MAX,
  SPACE_ABOUT_MIN,
  SPACE_PHOTOS_MAX,
  SPACE_RULES_MAX,
  type PostPhoto,
  type Rule,
  type Space,
} from '@/data/api';
import { Photo } from '@/features/media/Photo';
import { ComposePhotos } from '@/features/media/ComposePhotos';
import type { Media } from '@/data/api/dto';
import { mediaApi } from '@/data/api/media';
import { describeError } from '@/features/auth/messages';
import { uploadPhoto } from '@/features/media/upload';
import { Button, Chip, Lock } from '@/ui';
import { SpaceBadge } from './SpaceBadge';

/** Soft colours first, then deep ones. Words on a space's colour switch to light on the deep ones. */
export const SPACE_COLOURS: { hex: string; name: string }[] = [
  { hex: '#FFF1C7', name: 'Butter' },
  { hex: '#FBD8C4', name: 'Peach' },
  { hex: '#F7D6E0', name: 'Blush' },
  { hex: '#E4DDF5', name: 'Lavender' },
  { hex: '#D8ECF7', name: 'Sky' },
  { hex: '#CBEAE4', name: 'Mint' },
  { hex: '#DDEBC8', name: 'Pistachio' },
  { hex: '#F3E6CF', name: 'Sand' },
  { hex: '#F5C242', name: 'Sunshine' },
  { hex: '#C8432F', name: 'Coral' },
  { hex: '#C2410C', name: 'Rust' },
  { hex: '#8A2D52', name: 'Plum' },
  { hex: '#7A5FC4', name: 'Violet' },
  { hex: '#2E5AAC', name: 'Blue' },
  { hex: '#1C8174', name: 'Teal' },
  { hex: '#2F6E54', name: 'Forest' },
  { hex: '#6B4226', name: 'Cocoa' },
  { hex: '#1B2240', name: 'Navy' },
];
const EMOJI = ['☕', '📚', '🌙', '🍳', '⚽', '🎵', '🌿', '🏃', '🎨', '💼', '🙏', '🧵'];
const STARTER_RULES: Rule[] = [
  { title: 'Be kind', detail: 'Disagree with ideas, never with people.' },
  { title: 'Stay on topic' },
  { title: 'No selling or promotion' },
  { title: 'What’s shared here stays here' },
  { title: 'Ask before sharing a photo of someone' },
];

export type SpaceDraft = {
  title: string;
  about: string;
  colour: string;
  /** what stands for it in lists; `mark` is its emoji, `picture` its photo */
  look: Look;
  mark: string | null;
  picture: PostPhoto | null;
  /** across the top of it */
  cover: PostPhoto | null;
  private: boolean;
  rules: Rule[];
  photos: PostPhoto[];
  topics: string[];
  ownTopics: string[];
};

export function draftOf(s?: Space): SpaceDraft {
  if (!s)
    return {
      title: '',
      about: '',
      colour: SPACE_COLOURS[0]!.hex,
      look: 'ours',
      mark: null,
      picture: null,
      cover: null,
      private: false,
      rules: [],
      photos: [],
      topics: [],
      ownTopics: [],
    };
  const letter = s.title[0]?.toUpperCase();
  return {
    title: s.title,
    about: s.about,
    colour: s.colour,
    look: s.picture ? 'photo' : !s.initial ? 'ours' : s.initial === letter ? 'letter' : 'emoji',
    mark: s.initial === letter ? null : s.initial || null,
    picture: s.picture ?? null,
    cover: s.cover ?? null,
    private: !!s.private,
    rules: s.rules ?? [],
    photos: s.photos ?? [],
    topics: s.topics ?? [],
    ownTopics: s.ownTopics ?? [],
  };
}

const LOOKS = { ours: 'Ours', emoji: 'Emoji', photo: 'Photo', letter: 'Letter' };
type Look = keyof typeof LOOKS;

type Props = {
  initial: SpaceDraft;
  submitLabel: string;
  busy: boolean;
  error: string | null;
  onSubmit: (d: SpaceDraft) => void;
  /** a new name waiting for the team's yes, and the one that stays up until then */
  waiting?: { name: string; now: string } | undefined;
  /** shown under the save button (e.g. deleting, when editing) */
  footer?: React.ReactNode;
};

/** Name, what it's about, how it looks and its house rules. Used to start a space and to edit one. */
export function SpaceEditor({ initial, submitLabel, busy, error, onSubmit, waiting, footer }: Props) {
  // how many photos a space may have: the team sets it in the app
  const photosMax =
    useQuery({ queryKey: ['media', 'limits'], queryFn: mediaApi.limits, staleTime: 10 * 60_000, retry: 1 }).data
      ?.space_photos ?? SPACE_PHOTOS_MAX;
  const uid = useId();
  const [d, setD] = useState<SpaceDraft>(initial);
  // an emoji not picked yet is still ours
  const look = d.look === 'emoji' && !d.mark ? 'ours' : d.look;
  const [chose, setChose] = useState(!!initial.title);
  const [uploading, setUploading] = useState(false);
  const [sendingPhotos, setSendingPhotos] = useState(false);
  const [kept] = useState(() => new Set(initial.photos.map((p) => p.id)));
  const set = (patch: Partial<SpaceDraft>) => setD((x) => ({ ...x, ...patch }));
  const about = d.about.trim().length;
  const short = SPACE_ABOUT_MIN - about;
  const rulesOk = d.rules.every((r) => r.title.trim().length >= 3);
  const ready =
    d.title.trim().length >= 3 &&
    short <= 0 &&
    rulesOk &&
    !uploading &&
    !sendingPhotos &&
    (look !== 'photo' || !!d.picture);
  const label = 'mb-1.5 mt-5 block text-[13px] font-bold text-muted';
  const preview = {
    title: d.title || 'Your space',
    initial: look === 'ours' ? '' : (look === 'emoji' && d.mark) || (d.title.trim()[0] ?? 'S').toUpperCase(),
    colour: d.colour,
    picture: look === 'photo' ? d.picture : null,
  };

  return (
    <>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (ready)
            onSubmit({
              ...d,
              look,
              mark: look === 'emoji' ? d.mark : null,
              picture: look === 'photo' ? d.picture : null,
              rules: d.rules.map((r) => ({
                title: r.title.trim(),
                ...(r.detail?.trim() ? { detail: r.detail.trim() } : {}),
              })),
            });
        }}
      >
        <label className={label} htmlFor={`${uid}-name`}>
          Name
        </label>
        <input
          id={`${uid}-name`}
          className="nm-field"
          placeholder="Slow mornings"
          value={d.title}
          onChange={(e) => set({ title: e.target.value })}
          maxLength={40}
        />
        {waiting && d.title.trim() === waiting.name ? (
          <p className="m-0 mt-2 flex flex-wrap items-center gap-2 text-sm">
            <span className="rounded-full border-[1.5px] border-ink bg-butter px-2.5 py-0.5 text-[12.5px] font-bold">
              Waiting for approval
            </span>
            <span>
              Still <b>{waiting.now}</b> for now
            </span>
          </p>
        ) : null}

        <p className={label} id={`${uid}-who`}>
          Who can join
        </p>
        <div className="flex flex-wrap gap-2" role="group" aria-labelledby={`${uid}-who`}>
          <Chip pressed={!d.private} className="min-h-11 text-[15px]" onClick={() => set({ private: false })}>
            Anyone
          </Chip>
          <Chip pressed={d.private} className="min-h-11 text-[15px]" onClick={() => set({ private: true })}>
            <Lock /> Ask a keeper first
          </Chip>
        </div>

        <label className={label} htmlFor={`${uid}-about`}>
          What’s it about?
        </label>
        <textarea
          id={`${uid}-about`}
          className="nm-field resize-none"
          rows={4}
          placeholder="Who it’s for and what people do here. Coffee, quiet, and starting the day gently, together."
          value={d.about}
          onChange={(e) => set({ about: e.target.value })}
          maxLength={SPACE_ABOUT_MAX}
          aria-describedby={`${uid}-count`}
        />
        <p
          id={`${uid}-count`}
          className={['m-0 mt-1 text-right text-xs', short > 0 ? 'font-bold text-rust-deep' : 'text-muted'].join(' ')}
        >
          {short > 0
            ? `${short} more ${short === 1 ? 'character' : 'characters'}, so people know what they’re joining`
            : `${about}/${SPACE_ABOUT_MAX}`}
        </p>

        <fieldset className="m-0 mt-5 border-0 p-0">
          <legend className="mb-2 p-0 text-[13px] font-bold text-muted">Its picture</legend>
          <div className="flex items-center gap-3 rounded-2xl border-[1.5px] border-dashed border-ink/40 p-3">
            <SpaceBadge space={preview} size={52} />
            <div className="min-w-0">
              <p className="m-0 truncate text-[17px] font-bold">{preview.title}</p>
              <p className="m-0 text-[13px] text-muted">This is how it shows in lists.</p>
            </div>
          </div>
          <div role="radiogroup" aria-label="Show it with" className="mt-4 grid grid-cols-4 gap-2">
            {(Object.keys(LOOKS) as Look[]).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={d.look === k}
                onClick={() => {
                  setChose(true);
                  set({ look: k });
                }}
                className={[
                  'min-h-11 rounded-full border-[1.5px] border-ink text-[15px] font-bold',
                  d.look === k ? 'bg-ink text-paper' : 'bg-paper text-ink',
                ].join(' ')}
              >
                {LOOKS[k]}
              </button>
            ))}
          </div>

          {d.look === 'emoji' ? (
            <div className="mt-3">
              <div className="flex flex-wrap gap-1.5">
                {EMOJI.map((e) => (
                  <button
                    key={e}
                    type="button"
                    aria-label={`Use ${e}`}
                    aria-pressed={d.mark === e}
                    onClick={() => set({ mark: e })}
                    className={[
                      'grid size-11 place-items-center rounded-xl border-[1.5px] text-[22px]',
                      d.mark === e ? 'border-ink bg-butter' : 'border-ink/20 bg-paper',
                    ].join(' ')}
                  >
                    {e}
                  </button>
                ))}
              </div>
              <label className="mt-2 flex items-center gap-2 text-[14px] text-muted">
                Or type your own
                <input
                  className="nm-field !w-20 text-center text-[20px]"
                  aria-label="Your own emoji"
                  value={d.mark && !EMOJI.includes(d.mark) ? d.mark : ''}
                  onChange={(e) => set({ mark: firstEmoji(e.target.value) })}
                />
              </label>
            </div>
          ) : null}

          {d.look === 'photo' ? (
            <PhotoPicker
              what="its picture"
              photo={d.picture}
              onChange={(picture) => set({ picture })}
              onBusy={setUploading}
            />
          ) : null}
        </fieldset>

        <fieldset className="m-0 mt-6 border-0 p-0">
          <legend className="p-0 text-[13px] font-bold text-muted">
            Cover, across the top <span className="font-semibold">(optional)</span>
          </legend>
          {d.cover ? (
            <div className="mt-2 overflow-hidden rounded-2xl border-[1.5px] border-ink">
              <Photo media={d.cover} ratio="3 / 1" frameless rounded="rounded-none" sizes="560px" />
            </div>
          ) : null}
          <PhotoPicker
            what="a cover photo"
            photo={d.cover}
            // until they choose a picture themselves, it stands for the space in lists too
            onChange={(cover) => set({ cover, ...(cover && !chose ? { look: 'photo', picture: cover } : {}) })}
            onBusy={setUploading}
          />
        </fieldset>

        <fieldset className="m-0 mt-6 border-0 p-0">
          <legend className="mb-2 p-0 text-[13px] font-bold text-muted">Its colour</legend>
          <div>
            <div className="grid grid-cols-6 gap-2 sm:grid-cols-9" role="radiogroup" aria-label="Colour">
              {SPACE_COLOURS.map((c) => {
                const on = d.colour.toUpperCase() === c.hex;
                return (
                  <button
                    key={c.hex}
                    type="button"
                    role="radio"
                    aria-label={c.name}
                    aria-checked={on}
                    onClick={() => set({ colour: c.hex })}
                    className="aspect-square min-h-11 w-full rounded-xl"
                    style={{
                      background: c.hex,
                      border: on
                        ? '3px solid var(--color-ink)'
                        : '2px solid color-mix(in srgb, var(--color-ink) 30%, transparent)',
                      boxShadow: on ? 'inset 0 0 0 2px var(--color-paper)' : undefined,
                    }}
                  />
                );
              })}
            </div>
            <label className="mt-2.5 flex min-h-11 items-center gap-2.5 text-[14px] font-semibold text-muted">
              <input
                type="color"
                className="h-11 w-14 cursor-pointer rounded-lg border-[1.5px] border-ink bg-paper p-1"
                value={d.colour}
                onChange={(e) => set({ colour: e.target.value.toUpperCase() })}
              />
              {SPACE_COLOURS.some((c) => c.hex === d.colour.toUpperCase()) ? 'Or pick any colour' : 'Your own colour'}
            </label>
          </div>
        </fieldset>

        <fieldset className="m-0 mt-6 border-0 p-0">
          <legend className="p-0 text-[13px] font-bold text-muted">
            Photos <span className="font-semibold">(optional, up to {photosMax})</span>
          </legend>
          <p className="m-0 mt-1 text-[14px] leading-snug text-muted">
            A few pictures of what happens here. People see them before they join.
          </p>
          <ComposePhotos
            what="space"
            max={photosMax}
            kept={kept}
            value={d.photos}
            onChange={(photos) => set({ photos })}
            onBusy={setSendingPhotos}
          />
        </fieldset>

        <fieldset className="m-0 mt-6 border-0 p-0">
          <legend className="p-0 text-[13px] font-bold text-muted">
            Topics <span className="font-semibold">(up to 3)</span>
          </legend>
          <div className="mt-2">
            <TopicPicker
              label="Topics"
              grouped={false}
              max={3}
              ownMax={3}
              picked={d.topics}
              onPicked={(topics) => set({ topics })}
              own={d.ownTopics}
              onOwn={(ownTopics) => set({ ownTopics })}
            />
          </div>
        </fieldset>

        <RulesEditor rules={d.rules} onChange={(rules) => set({ rules })} />

        {error ? (
          <p role="alert" className="m-0 mt-4 font-bold text-rust-deep">
            {error}
          </p>
        ) : null}
        <Button type="submit" className="mt-6 w-full" disabled={busy || !ready}>
          {busy ? 'Saving…' : submitLabel}
        </Button>
      </form>
      {/* outside the form: it has buttons and a form of its own, which mustn't save this one */}
      {footer}
    </>
  );
}

/** The first emoji in what was typed (one grapheme), or null. Letters and digits don't count. */
function firstEmoji(v: string): string | null {
  const seg = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(v.trim())][0]?.segment;
  return seg && !/[\p{L}\p{N}\s]/u.test(seg) && seg.length <= 8 ? seg : null;
}

function PhotoPicker({
  what,
  photo,
  onChange,
  onBusy,
}: {
  what: string;
  photo: PostPhoto | null;
  onChange: (m: Media | null) => void;
  onBusy: (b: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const limits = useQuery({
    queryKey: ['media', 'limits'],
    queryFn: mediaApi.limits,
    staleTime: 10 * 60_000,
    retry: 1,
  });
  const [progress, setProgress] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function picked(file: File | undefined) {
    if (input.current) input.current.value = '';
    if (!file || !limits.data) return;
    setProblem(null);
    setProgress(0);
    onBusy(true);
    try {
      onChange(await uploadPhoto(file, { limits: limits.data, onProgress: (p) => setProgress(p.percent) }));
    } catch (e) {
      setProblem(describeError(e));
    } finally {
      setProgress(null);
      onBusy(false);
    }
  }

  return (
    <div className="mt-3">
      <input
        ref={input}
        type="file"
        accept={(limits.data?.content_types ?? ['image/jpeg', 'image/png', 'image/webp']).join(',')}
        className="sr-only"
        tabIndex={-1}
        aria-label={`Choose ${what}`}
        onChange={(e) => void picked(e.target.files?.[0])}
      />
      <div className="flex flex-wrap items-center gap-2.5">
        <Button
          type="button"
          variant="secondary"
          disabled={progress !== null || limits.isError}
          onClick={() => input.current?.click()}
        >
          {progress !== null ? `Uploading… ${progress}%` : photo ? 'Change it' : 'Choose a photo'}
        </Button>
        {photo && progress === null ? (
          <button
            type="button"
            aria-label={`Take off ${what}`}
            onClick={() => onChange(null)}
            className="min-h-11 bg-transparent px-1 text-sm font-semibold text-muted underline"
          >
            Take it off
          </button>
        ) : null}
      </div>
      {limits.isError ? <p className="m-0 mt-1.5 text-[13px] text-muted">Photos are switched off for now.</p> : null}
      {problem ? (
        <p role="alert" className="m-0 mt-1.5 text-sm font-semibold text-rust">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

function RulesEditor({ rules, onChange }: { rules: Rule[]; onChange: (r: Rule[]) => void }) {
  const unused = STARTER_RULES.filter(
    (s) => !rules.some((r) => r.title.trim().toLowerCase() === s.title.toLowerCase()),
  );
  const full = rules.length >= SPACE_RULES_MAX;
  const edit = (i: number, patch: Partial<Rule>) => onChange(rules.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const move = (i: number, by: -1 | 1) => {
    const next = [...rules];
    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
    onChange(next);
  };

  return (
    <fieldset className="m-0 mt-6 border-0 p-0">
      <legend className="p-0 text-[13px] font-bold text-muted">
        House rules <span className="font-semibold">(optional)</span>
      </legend>
      <p className="m-0 mt-1 text-[14px] leading-snug text-muted">
        People see these before they join, and agree to them as they do. A few clear ones work better than many.
      </p>

      {rules.length ? (
        <ol className="m-0 mt-3 flex list-none flex-col gap-2.5 p-0">
          {rules.map((r, i) => (
            <li key={i} className="rounded-2xl border-[1.5px] border-ink bg-paper p-2.5">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="grid size-7 flex-none place-items-center rounded-full bg-ink text-[13px] font-bold text-paper"
                >
                  {i + 1}
                </span>
                <input
                  className="nm-field min-w-0 flex-1 !min-h-10 font-bold"
                  aria-label={`Rule ${i + 1}`}
                  placeholder="Be kind"
                  maxLength={60}
                  value={r.title}
                  onChange={(e) => edit(i, { title: e.target.value })}
                />
              </div>
              <input
                className="nm-field mt-3 !min-h-10 text-base md:text-[14px]"
                aria-label={`What rule ${i + 1} means (optional)`}
                placeholder="What it means here (optional)"
                maxLength={160}
                value={r.detail ?? ''}
                onChange={(e) => edit(i, { detail: e.target.value })}
              />
              <div className="mt-2.5 flex justify-end gap-1">
                <button
                  type="button"
                  aria-label={`Move rule ${i + 1} up`}
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                  className="min-h-9 rounded-full bg-transparent px-2.5 text-[13px] font-bold text-muted disabled:opacity-30"
                >
                  ↑ Up
                </button>
                <button
                  type="button"
                  aria-label={`Move rule ${i + 1} down`}
                  disabled={i === rules.length - 1}
                  onClick={() => move(i, 1)}
                  className="min-h-9 rounded-full bg-transparent px-2.5 text-[13px] font-bold text-muted disabled:opacity-30"
                >
                  ↓ Down
                </button>
                <button
                  type="button"
                  aria-label={`Remove rule ${i + 1}`}
                  onClick={() => onChange(rules.filter((_, j) => j !== i))}
                  className="min-h-9 rounded-full bg-transparent px-2.5 text-[13px] font-bold text-rust-deep"
                >
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ol>
      ) : null}

      {!full && unused.length ? (
        <div className="mt-3">
          <p className="m-0 mb-1.5 text-[13px] font-semibold text-muted">Quick start</p>
          <div className="flex flex-wrap gap-1.5">
            {unused.map((s) => (
              <button
                key={s.title}
                type="button"
                onClick={() => onChange([...rules, s])}
                className="min-h-10 rounded-full border-[1.5px] border-dashed border-ink/50 bg-transparent px-3 text-[14px] font-semibold text-ink"
              >
                + {s.title}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {!full ? (
        <Button type="button" variant="secondary" className="mt-3" onClick={() => onChange([...rules, { title: '' }])}>
          Write your own rule
        </Button>
      ) : (
        <p className="m-0 mt-3 text-[13px] text-muted">That’s {SPACE_RULES_MAX}, the most a space can have.</p>
      )}
    </fieldset>
  );
}
