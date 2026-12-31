import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorCode, qk } from '@/data/api';
import { Button, Chip, Sheet, Switch, useToast, useStillHere } from '@/ui';
import { JoinFirst } from '@/features/spaces/JoinFirst';
import { SpaceChoice, useDefaultSpace, useEnsureJoined } from '@/features/spaces/SpaceChoice';
import { half } from '@/data/device/half';
import { useHalf } from '@/data/device/useHalf';
import { useRoomUi, type ComposeDraft, type ComposeStart } from '@/features/rooms/roomStore';
import { MOODS, PLAIN_POST, wordsStyle, type Look } from '@/features/journal/look';
import { LookPicker } from '@/features/journal/LookPicker';
import { StyledTextarea } from '@/features/journal/StyledPage';
import { VoiceRecorder } from '@/features/voice/VoiceRecorder';
import { VoicePlayer } from '@/features/voice/VoicePlayer';
import { dropVoice } from '@/features/voice/drop';
import { localVoiceId, uploadTransport } from '@/features/voice/transport';
import { voiceRepo } from '@/data/journal/book';
import type { VoiceRef } from '@/data/api';
import type { Media } from '@/data/api/dto';
import { ComposePhotos } from '@/features/media/ComposePhotos';
import { useAuth } from '@/features/auth/store';
import { EmojiBar } from '@/features/emoji/EmojiBar';
import type { Box } from '@/features/emoji/EmojiPanel';
import { InBox } from '@/features/emoji/inBox';
import { useToBox, useWithCodes } from '@/features/emoji/data';

type HalfPost = { kind: 'words' | 'list'; text: string; title: string; items: string; look: Look; mood?: string };

/** Post to a space: words (styled with the same kit as the notebook) with photos if you like, a short list, or a recording. */
export function ComposeSheet() {
  const { composeSpace, composeDraft, composeStart, closeCompose: close } = useRoomUi();
  return (
    <Sheet open={composeSpace !== undefined} onClose={close} title="Post to a space" size="tall">
      <JoinFirst close={close}>
        {(joined) => <Form initialSpace={joined ?? composeSpace ?? null} draft={composeDraft} start={composeStart} />}
      </JoinFirst>
    </Sheet>
  );
}

function Form({
  initialSpace,
  draft,
  start,
}: {
  initialSpace: string | null;
  draft: ComposeDraft | null;
  start: ComposeStart | null;
}) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const close = useRoomUi((s) => s.closeCompose);
  const still = useStillHere();
  const { spaces, fallback } = useDefaultSpace(initialSpace);
  const [picked, setPicked] = useState<string | null>(null);
  const spaceId = picked ?? fallback;
  const ensureJoined = useEnsureJoined();
  const { data: found = [] } = useQuery({ queryKey: qk.findSpaces(''), queryFn: () => api.findSpaces('') });
  // what you were writing last time, if it was never posted (not when you bring a journal page)
  const [was] = useState(() => (draft ? null : half.get<HalfPost>(useAuth.getState().user?.id, 'post')));
  // a journal page with a voice note goes out as a recording, its words the line about it
  const [kind, setKind] = useState<'words' | 'list' | 'voice'>(
    draft?.voice ? 'voice' : start === 'voice' || start === 'list' ? start : (was?.kind ?? 'words'),
  );
  const [voice, setVoice] = useState<VoiceRef | undefined>(draft?.voice);
  const [ownRec, setOwnRec] = useState(!!draft?.voice);
  const [sending, setSending] = useState(false);
  // the journal keeps its own voice note: taking it out of the post must not delete it there
  const journalVoice = draft?.voice?.ref;
  // from your journal: the same words, looking the way they do there
  const toBox = useToBox();
  const [text, setText] = useState(() => toBox(draft?.text ?? was?.text ?? ''));
  const [look, setLook] = useState<Look>(draft ? { ...draft.look, mood: undefined } : (was?.look ?? PLAIN_POST));
  const [title, setTitle] = useState(() => toBox(was?.title ?? ''));
  const [items, setItems] = useState(() => toBox(was?.items ?? ''));
  const [mood, setMood] = useState<string | undefined>(draft?.look.mood ?? was?.mood);
  const [photos, setPhotos] = useState<Media[]>([]);
  const [uploading, setUploading] = useState(false);
  const [commentsOff, setCommentsOff] = useState(false);
  const othersMayShare = useAuth((s) => s.user?.profile.posts_shareable ?? true);
  const lines = items
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);
  const lineTooLong = kind === 'voice' && text.trim().length > 280;
  const ready =
    !!spaceId &&
    !sending &&
    (kind === 'words'
      ? (!!text.trim() || photos.length > 0) && !uploading
      : kind === 'voice'
        ? !!voice && ownRec && !uploading && !lineTooLong
        : !!title.trim() && lines.length > 0);
  const space = [...spaces, ...found].find((s) => s.id === spaceId);
  // they tapped "Say the first thing": the words box is ready to type in. The attribute is what a dialog looks
  // for when it opens; the short wait covers browsers that ignore it.
  const wordsBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (start !== 'words') return;
    const box = wordsBox.current?.querySelector('textarea');
    box?.setAttribute('autofocus', '');
    const t = setTimeout(() => box?.focus(), 0);
    return () => clearTimeout(t);
  }, [start]);
  const label = 'nm-muted mb-1.5 mt-4 block text-[13px] font-bold';
  // emojis go in the box they were last typing in
  const codes = useWithCodes();
  const letGo = useHalf<HalfPost>(
    'post',
    {
      kind: kind === 'list' ? 'list' : 'words',
      text: codes(text),
      title: codes(title),
      items: codes(items),
      look,
      ...(mood ? { mood } : {}),
    },
    !(text + title + items).trim(),
    !!draft,
  );
  const lastBox = useRef<Box | null>(null);
  const boxes = useRef<HTMLDivElement>(null);
  const box = () =>
    lastBox.current?.isConnected
      ? lastBox.current
      : (boxes.current?.querySelector<Box>('[data-words] textarea, [data-words] input.nm-field') ?? null);

  const at = (which: string) => boxes.current?.querySelector<Box>(`[data-words] ${which}`) ?? null;

  /** a voice note from your journal is uploaded first, so others can hear it */
  const sendable = async (v: VoiceRef): Promise<VoiceRef> => {
    const id = localVoiceId(v);
    if (!id) return v;
    const sound = await voiceRepo.sound(id);
    if (!sound) throw new Error('voice_missing');
    return api.uploadVoice(sound, v.secs);
  };

  const post = async () => {
    if (!spaceId) return;
    setSending(true);
    try {
      await ensureJoined(spaceId, spaces);
      const s = wordsStyle(look);
      const off = commentsOff ? { commentsOff: true } : {};
      await api.createPost({
        ...off,
        ...(kind === 'words'
          ? {
              spaceId,
              kind,
              text: codes(text.trim()),
              words: { bg: look.bg, fg: s.fg, font: look.font, size: look.size, align: look.align },
              mood,
              ...(photos.length ? { photos: photos.map((p) => p.id) } : {}),
            }
          : kind === 'voice'
            ? {
                spaceId,
                kind,
                voice: await sendable(voice!),
                ...(text.trim() ? { text: codes(text.trim()) } : {}),
                mood,
                ...(photos.length ? { photos: photos.map((p) => p.id) } : {}),
              }
            : { spaceId, kind, list: { title: codes(title.trim()), items: lines.map(codes) }, mood }),
      });
      if (!draft) letGo();
      await Promise.all([qc.invalidateQueries({ queryKey: ['feed'] }), qc.invalidateQueries({ queryKey: qk.myPosts })]);
      if (still()) close();
      say(`Posted in ${space?.title.split(',')[0] ?? 'your space'}. You can pull it back from Home any time.`);
    } catch (e) {
      if (errorCode(e) !== 'confirm_email') say('Could not post that. Try again.'); // they closed the 6 digits: it's still here
    } finally {
      setSending(false);
    }
  };

  /** under the words: emojis, photos, and whether people can comment */
  const bar = (photo?: ReactNode) => (
    <EmojiBar into={box}>
      {photo}
      <div className="ml-auto">
        <Switch on={!commentsOff} label="Comments" onChange={(on) => setCommentsOff(!on)} />
      </div>
    </EmojiBar>
  );

  return (
    <div
      ref={boxes}
      onFocus={(e) => {
        const t = e.target as Element;
        if (t.closest('[data-words]') && t.matches('textarea, input.nm-field') && !t.closest('[data-emojis]'))
          lastBox.current = t as Box;
      }}
    >
      <SpaceChoice value={spaceId} onChange={setPicked} />
      <p className={label}>What kind</p>
      <div className="flex gap-2">
        <Chip pressed={kind === 'words'} className="min-h-11 text-[15px]" onClick={() => setKind('words')}>
          Words
        </Chip>
        <Chip pressed={kind === 'list'} className="min-h-11 text-[15px]" onClick={() => setKind('list')}>
          List
        </Chip>
        <Chip pressed={kind === 'voice'} className="min-h-11 text-[15px]" onClick={() => setKind('voice')}>
          Recording
        </Chip>
      </div>
      {kind === 'words' ? (
        <div ref={wordsBox} data-words className="mt-3">
          <StyledTextarea
            look={look}
            aria-label="What you want to say"
            placeholder="What would you like to share?"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={photos.length ? 3 : 5}
          />
          <ComposePhotos
            value={photos}
            onChange={setPhotos}
            onBusy={setUploading}
            openNow={start === 'photo'}
            bar={bar}
          />
          {/* the style choices sit right under the words, always there, so every change shows as you tap */}
          <LookPicker
            look={{ ...look, mood }}
            onChange={(l) => {
              setLook({ ...l, mood: undefined });
              setMood(l.mood);
            }}
          />
        </div>
      ) : kind === 'voice' ? (
        <div data-words className="mt-3">
          {voice ? (
            <VoicePlayer
              voice={voice}
              onRemove={() => {
                if (voice.ref !== journalVoice) void dropVoice(voice);
                setVoice(undefined);
              }}
            />
          ) : (
            <VoiceRecorder onDone={setVoice} transport={uploadTransport} />
          )}
          <label className="mt-3 flex min-h-11 items-center gap-2.5 text-[15px] font-bold">
            <input
              type="checkbox"
              className="size-5 accent-teal"
              checked={ownRec}
              onChange={(e) => setOwnRec(e.target.checked)}
            />
            This recording is mine
          </label>
          <input
            className="nm-field mt-4"
            aria-label="A line about it (optional)"
            placeholder="A line about it (optional)"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <InBox box={() => at('input.nm-field')} text={text} />
          <ComposePhotos value={photos} onChange={setPhotos} onBusy={setUploading} bar={bar} />
          {lineTooLong ? (
            <p className="m-0 mt-1 text-right text-[13px] font-bold text-rust-deep">{text.trim().length}/280</p>
          ) : null}
        </div>
      ) : (
        <div data-words className="mt-3">
          <input
            className="nm-field"
            aria-label="List title"
            placeholder="Small things that helped this week"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <InBox box={() => at('input')} text={title} />
          <textarea
            className="nm-field nm-lined mt-4"
            aria-label="List items, one per line"
            placeholder={'One per line'}
            rows={5}
            value={items}
            onChange={(e) => setItems(e.target.value)}
          />
          <InBox box={() => at('textarea')} text={items} />
          {bar()}
        </div>
      )}
      {kind !== 'words' ? (
        <>
          <p className={label}>How are you feeling? (optional)</p>
          <div className="flex flex-wrap gap-2">
            {MOODS.map((m) => (
              <Chip
                key={m}
                pressed={mood === m}
                className="min-h-11 text-[15px]"
                onClick={() => setMood(mood === m ? undefined : m)}
              >
                {m}
              </Chip>
            ))}
          </div>
        </>
      ) : null}
      <p className="nm-muted m-0 mt-3 text-sm">
        People in {space?.title.split(',')[0] ?? 'this space'} see it
        {othersMayShare ? ', and can share it without your name' : ''}. Hearts are private; nobody sees a total.
      </p>
      <Button className="mt-3 w-full" disabled={!ready} onClick={() => void post()}>
        {uploading ? 'Adding your photos…' : sending ? 'Posting…' : 'Post'}
      </Button>
    </div>
  );
}
