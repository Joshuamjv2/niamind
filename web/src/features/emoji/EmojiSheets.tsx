import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { emojiApi, type MadeEmoji } from '@/data/api/emojis';
import { mediaApi } from '@/data/api/media';
import { api, errorCode, qk } from '@/data/api';
import { PickFriends, andNames } from '@/features/people/PickFriends';
import { describeError } from '@/features/auth/messages';
import { useSafety } from '@/features/safety/safetyStore';
import { uploadPhoto } from '@/features/media/upload';
import { Button, Sheet, useStillHere, useToast, Waiting } from '@/ui';
import { EmojiPicture } from './Emojied';
import { useEmojiSheet, useLibrary, useMade, useRefreshEmojis, type UsualEmoji } from './data';
import { spoken, tidyName } from './text';

/** One emoji (add it, send it, rename it, report it), and making a new one. */
export function EmojiSheets() {
  const { made, usual, making, close } = useEmojiSheet();
  return (
    <>
      <Sheet open={!!made} onClose={close} title="Emoji" hideTitle>
        {made ? <Made key={made} code={made} /> : null}
      </Sheet>
      <Sheet open={!!usual} onClose={close} title="Emoji" hideTitle>
        {usual ? <UsualOne key={usual.emoji} e={usual} /> : null}
      </Sheet>
      <Sheet open={!!making} onClose={close} title="Make an emoji">
        {making ? <Make done={making} /> : null}
      </Sheet>
    </>
  );
}

const failed = (e: unknown) =>
  ['name_taken', 'library_full', 'not_found', 'rate_limited'].includes(errorCode(e))
    ? describeError(e)
    : 'That did not work. Try again.';

function Top({ art, name }: { art: ReactNode; name: string }) {
  return (
    <div className="flex items-center gap-4 pb-1 pr-12">
      <span className="grid size-16 flex-none place-items-center text-[52px] leading-none">{art}</span>
      <h2 className="m-0 min-w-0 font-display text-xl font-bold [overflow-wrap:anywhere]">{name}</h2>
    </div>
  );
}

const NameField = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
  <label className="mt-3 block">
    <span className="nm-muted mb-1.5 block text-[13px] font-bold">Name</span>
    <input
      className="nm-field font-bold"
      autoCapitalize="none"
      autoComplete="off"
      maxLength={24}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  </label>
);

function Made({ code }: { code: string }) {
  const e = useMade(code);
  const close = useEmojiSheet((s) => s.close);
  const report = useSafety((s) => s.openReport);
  const refresh = useRefreshEmojis();
  const say = useToast((s) => s.say);
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  if (e === undefined) return <Waiting as="list" n={1} className="py-3" />;
  if (!e) return <p className="m-0 py-6 pr-12 font-bold">That emoji isn’t there any more.</p>;
  const typed = name ?? spoken(e.name);
  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      await refresh(code);
      close();
      say(done);
    } catch (err) {
      say(failed(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <Top art={<EmojiPicture url={e.url} name="" className="size-16" />} name={spoken(e.name)} />
      {e.saved ? (
        <>
          <SendIt e={e} />
          <NameField value={typed} onChange={setName} />
          <Button
            className="mt-4 w-full"
            disabled={busy || !tidyName(typed) || tidyName(typed) === e.name}
            onClick={() => void act(() => emojiApi.rename(code, typed), 'Renamed.')}
          >
            Save the name
          </Button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              e.mine && !sure
                ? setSure(true)
                : void act(() => emojiApi.remove(code), e.mine ? 'Deleted.' : 'Removed from your emojis.')
            }
            className="mt-1.5 min-h-11 w-full bg-transparent text-[15px] font-bold text-rust-deep"
          >
            {e.mine ? (sure ? 'Yes, delete it for everyone' : 'Delete') : 'Remove from my emojis'}
          </button>
        </>
      ) : (
        <Button
          className="mt-4 w-full"
          disabled={busy}
          onClick={() => void act(() => emojiApi.save(code), 'Added to your emojis.')}
        >
          Add to my emojis
        </Button>
      )}
      {e.saved ? null : <SendIt e={e} />}
      {!e.mine ? (
        <button
          type="button"
          onClick={() => {
            close();
            report({ kind: 'emoji', id: e.id, about: { id: 'someone', name: 'Whoever made it' } });
          }}
          className="min-h-11 w-full bg-transparent text-[15px] font-bold text-rust-deep"
        >
          Report
        </button>
      ) : null}
    </div>
  );
}

/** To friends, inside Niamind. Closed until a face is tapped, so it stays small. */
function SendIt({ e }: { e: MadeEmoji }) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const close = useEmojiSheet((s) => s.close);
  const sentKey = ['emoji', e.code, 'sent'];
  const { data: circle } = useQuery({ queryKey: qk.circle, queryFn: api.circle });
  const { data: already = [] } = useQuery({ queryKey: sentKey, queryFn: () => emojiApi.sentTo(e.code) });
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const friends = circle?.friends ?? [];
  if (!friends.length) return null;
  const names = andNames(friends.filter((f) => picked.includes(f.id)).map((f) => f.name));
  const send = async () => {
    setBusy(true);
    try {
      await emojiApi.send(e.code, picked);
      void qc.invalidateQueries({ queryKey: sentKey });
      close();
      say(`Sent to ${names}.`);
    } catch (err) {
      if (errorCode(err) !== 'confirm_email') say(failed(err));
      setBusy(false);
    }
  };
  return (
    <section aria-label="Send it to a friend" className="mt-3">
      <h3 className="nm-heading m-0 mb-1">Send it to a friend</h3>
      <PickFriends friends={friends} already={already} picked={picked} onChange={setPicked} busy={busy} />
      {picked.length ? (
        <Button className="mt-3 w-full" disabled={busy} onClick={() => void send()}>
          {busy ? 'Sending…' : `Send to ${names}`}
        </Button>
      ) : null}
    </section>
  );
}

/** What a message's emoji offers, in the room's menu under it. */
export function SaveOrSend({ code, name }: { code: string; name: string }) {
  const e = useMade(code);
  return (
    <span className="inline-flex items-center gap-1.5">
      {e ? <EmojiPicture url={e.url} name={spoken(name)} className="size-6" /> : spoken(name)}
      {e?.saved ? 'Send' : 'Save or send'}
    </span>
  );
}

function UsualOne({ e }: { e: UsualEmoji }) {
  const own = useLibrary()?.names[e.emoji];
  const close = useEmojiSheet((s) => s.close);
  const refresh = useRefreshEmojis();
  const say = useToast((s) => s.say);
  const [name, setName] = useState(own ? spoken(own) : e.name.slice(0, 24));
  const [busy, setBusy] = useState(false);
  const save = async (v: string) => {
    setBusy(true);
    try {
      await emojiApi.nameUsual(e.emoji, tidyName(v));
      await refresh();
      close();
      say(v ? 'Renamed for you.' : 'Back to its usual name.');
    } catch (err) {
      say(failed(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <Top art={e.emoji} name={own ? spoken(own) : e.name} />
      <NameField value={name} onChange={setName} />
      <Button
        className="mt-4 w-full"
        disabled={busy || !tidyName(name) || tidyName(name) === (own ?? tidyName(e.name.slice(0, 24)))}
        onClick={() => void save(name)}
      >
        Save the name
      </Button>
      {own ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => void save('')}
          className="mt-1.5 min-h-11 w-full bg-transparent text-[15px] font-bold text-ink"
        >
          Use “{e.name}” again
        </button>
      ) : null}
    </div>
  );
}

const SIDE = 176; // the square on screen
const OUT = 256; // the picture that's sent

function Make({ done }: { done: (e: MadeEmoji) => void }) {
  const close = useEmojiSheet((s) => s.close);
  const refresh = useRefreshEmojis();
  const say = useToast((s) => s.say);
  const still = useStillHere();
  const limits = useQuery({
    queryKey: ['media', 'limits'],
    queryFn: mediaApi.limits,
    staleTime: 10 * 60_000,
    retry: 1,
  });
  const picker = useRef<HTMLInputElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [at, setAt] = useState({ x: 0, y: 0 }); // how far the photo is slid from the middle, on screen
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const drag = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => () => void (img && URL.revokeObjectURL(img.src)), [img]);

  const cover = img ? (SIDE / Math.min(img.naturalWidth, img.naturalHeight)) * zoom : 1;
  const w = (img?.naturalWidth ?? 0) * cover;
  const h = (img?.naturalHeight ?? 0) * cover;
  /** never past the photo's edge: the square is always full */
  const held = (v: number, side: number) => Math.max(-(side - SIDE) / 2, Math.min((side - SIDE) / 2, v));
  const x = held(at.x, w);
  const y = held(at.y, h);

  const choose = (f: File | undefined) => {
    if (!f) return;
    const next = new Image();
    next.onload = () => {
      setImg(next);
      setZoom(1);
      setAt({ x: 0, y: 0 });
    };
    next.onerror = () => {
      URL.revokeObjectURL(next.src);
      say('This photo can’t be opened here. Try another one.');
    };
    next.src = URL.createObjectURL(f);
  };

  const send = async () => {
    if (!img || !limits.data) return;
    setBusy(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = OUT;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, OUT, OUT);
      const k = OUT / SIDE;
      ctx.drawImage(img, ((SIDE - w) / 2 + x) * k, ((SIDE - h) / 2 + y) * k, w * k, h * k);
      const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.92));
      if (!blob) throw new Error('no_picture');
      const m = await uploadPhoto(new File([blob], 'emoji.jpg', { type: 'image/jpeg' }), { limits: limits.data });
      const e = await emojiApi.make(m.id, name);
      await refresh();
      if (still()) close();
      done(e);
    } catch (e) {
      if (errorCode(e) !== 'confirm_email') say(errorCode(e) === 'no_picture' ? failed(e) : describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <input
        ref={picker}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-label="Photo for the emoji"
        onChange={(e) => {
          choose(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {img ? (
        <div className="flex flex-col items-center">
          <div
            role="img"
            aria-label="Your emoji. Drag to move the photo"
            className="relative cursor-grab touch-none overflow-hidden rounded-[22%] border-[1.5px] border-ink bg-paper active:cursor-grabbing"
            style={{ width: SIDE, height: SIDE }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { x: e.clientX - x, y: e.clientY - y };
            }}
            onPointerMove={(e) => {
              if (drag.current) setAt({ x: e.clientX - drag.current.x, y: e.clientY - drag.current.y });
            }}
            onPointerUp={() => (drag.current = null)}
            onPointerCancel={() => (drag.current = null)}
          >
            <img
              src={img.src}
              alt=""
              draggable={false}
              className="pointer-events-none absolute max-w-none"
              style={{ width: w, height: h, left: (SIDE - w) / 2 + x, top: (SIDE - h) / 2 + y }}
            />
          </div>
          <input
            type="range"
            aria-label="Closer"
            min={1}
            max={4}
            step={0.02}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="mt-3 h-8 w-[220px] max-w-full accent-teal"
          />
          <button
            type="button"
            onClick={() => picker.current?.click()}
            className="min-h-11 bg-transparent px-2 font-bold text-link"
          >
            Another photo
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => picker.current?.click()}
          className="mx-auto grid size-44 place-items-center rounded-[22%] border-[1.5px] border-dashed border-ink bg-paper font-bold text-ink"
        >
          Choose a photo
        </button>
      )}
      <NameField value={name} onChange={setName} />
      {limits.isError ? (
        <p className="m-0 mt-2 text-sm font-bold text-rust-deep">{describeError(limits.error)}</p>
      ) : null}
      <Button
        className="mt-4 w-full"
        disabled={!img || !tidyName(name) || busy || !limits.data}
        onClick={() => void send()}
      >
        {busy ? 'Making it…' : 'Add to my emojis'}
      </Button>
    </div>
  );
}
