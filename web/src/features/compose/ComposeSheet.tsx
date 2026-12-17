import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { Button, Chip, Sheet, useToast } from '@/ui';
import { SpaceChoice, useDefaultSpace, useEnsureJoined } from '@/features/spaces/SpaceChoice';
import { useRoomUi } from '@/features/rooms/roomStore';
import { MOODS, PLAIN_POST, wordsStyle, type Look } from '@/features/journal/look';
import { LookPicker } from '@/features/journal/LookPicker';
import { StyledTextarea } from '@/features/journal/StyledPage';
import { VoiceRecorder } from '@/features/voice/VoiceRecorder';
import { VoicePlayer } from '@/features/voice/VoicePlayer';
import { dropVoice } from '@/features/voice/drop';
import { uploadTransport } from '@/features/voice/transport';
import type { VoiceRef } from '@/data/api';
import type { Media } from '@/data/api/dto';
import { ComposePhotos } from '@/features/media/ComposePhotos';

/** Post to a space: words (styled with the same kit as the notebook) with photos if you like, a short list, or a recording. */
export function ComposeSheet() {
  const { composeSpace, closeCompose: close } = useRoomUi();
  return (
    <Sheet open={composeSpace !== undefined} onClose={close} title="Post to a space" size="tall">
      <Form initialSpace={composeSpace ?? null} />
    </Sheet>
  );
}

function Form({ initialSpace }: { initialSpace: string | null }) {
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const close = useRoomUi((s) => s.closeCompose);
  const { spaces, fallback } = useDefaultSpace(initialSpace);
  const [picked, setPicked] = useState<string | null>(null);
  const spaceId = picked ?? fallback;
  const ensureJoined = useEnsureJoined();
  const { data: found = [] } = useQuery({ queryKey: qk.findSpaces(''), queryFn: () => api.findSpaces('') });
  const [kind, setKind] = useState<'words' | 'list' | 'voice'>('words');
  const [voice, setVoice] = useState<VoiceRef | undefined>();
  const [ownRec, setOwnRec] = useState(false);
  const [text, setText] = useState('');
  const [look, setLook] = useState<Look>(PLAIN_POST);
  const [styling, setStyling] = useState(false);
  const [title, setTitle] = useState('');
  const [items, setItems] = useState('');
  const [mood, setMood] = useState<string | undefined>();
  const [photos, setPhotos] = useState<Media[]>([]);
  const [uploading, setUploading] = useState(false);
  const lines = items.split('\n').map((x) => x.trim()).filter(Boolean);
  const ready = kind === 'words' ? (!!text.trim() || photos.length > 0) && !uploading : kind === 'voice' ? !!voice && ownRec : !!title.trim() && lines.length > 0;
  const space = [...spaces, ...found].find((s) => s.id === spaceId);
  const label = 'nm-muted mb-1.5 mt-4 block text-[13px] font-bold';

  const post = async () => {
    if (!spaceId) return;
    await ensureJoined(spaceId, spaces);
    const s = wordsStyle(look);
    await api.createPost(
      kind === 'words'
        ? { spaceId, kind, text: text.trim(), words: { bg: look.bg, fg: s.fg, font: look.font, size: look.size, align: look.align }, mood, ...(photos.length ? { photos: photos.map((p) => p.id) } : {}) }
        : kind === 'voice'
          ? { spaceId, kind, voice: voice!, ...(text.trim() ? { text: text.trim() } : {}), mood }
          : { spaceId, kind, list: { title: title.trim(), items: lines }, mood },
    );
    await Promise.all([qc.invalidateQueries({ queryKey: ['feed'] }), qc.invalidateQueries({ queryKey: qk.myPosts })]);
    close();
    say(`Posted in ${space?.title.split(',')[0] ?? 'your space'}. You can pull it back from Home any time.`);
  };

  return (
    <div>
      <SpaceChoice value={spaceId} onChange={setPicked} />
      <p className={label}>What kind</p>
      <div className="flex gap-2">
        <Chip pressed={kind === 'words'} className="min-h-11 text-[15px]" onClick={() => setKind('words')}>Words</Chip>
        <Chip pressed={kind === 'list'} className="min-h-11 text-[15px]" onClick={() => setKind('list')}>List</Chip>
        <Chip pressed={kind === 'voice'} className="min-h-11 text-[15px]" onClick={() => setKind('voice')}>Recording</Chip>
      </div>
      {kind === 'words' ? (
        <div className="mt-3">
          <StyledTextarea look={look} aria-label="What you want to say" placeholder="What would you like to share?" value={text} onChange={(e) => setText(e.target.value)} rows={photos.length ? 3 : 5} />
          <ComposePhotos value={photos} onChange={setPhotos} onBusy={setUploading} />
          <button type="button" aria-expanded={styling} onClick={() => setStyling((v) => !v)} className="mt-2 flex min-h-11 items-center gap-2 rounded-full border-[1.5px] border-ink bg-paper px-4 text-[15px] font-bold text-ink">
            <span aria-hidden="true" className="font-display text-[17px] font-extrabold">Aa</span>
            {styling ? 'Done' : 'Style'}
          </button>
          {styling ? <LookPicker look={{ ...look, mood }} onChange={(l) => { setLook({ ...l, mood: undefined }); setMood(l.mood); }} /> : null}
        </div>
      ) : kind === 'voice' ? (
        <div className="mt-3">
          {voice ? <VoicePlayer voice={voice} onRemove={() => { void dropVoice(voice); setVoice(undefined); }} /> : <VoiceRecorder onDone={setVoice} transport={uploadTransport} />}
          <label className="mt-3 flex min-h-11 items-center gap-2.5 text-[15px] font-bold">
            <input type="checkbox" className="size-5 accent-teal" checked={ownRec} onChange={(e) => setOwnRec(e.target.checked)} />
            This recording is mine
          </label>
          <input className="nm-field mt-2" aria-label="A line about it (optional)" placeholder="A line about it (optional)" value={text} onChange={(e) => setText(e.target.value)} />
          <p className="nm-muted m-0 mt-2 text-[13px] leading-snug">For now the sound stays on this phone: people see that you posted a recording, and it plays here. Sharing the sound itself comes with uploads.</p>
        </div>
      ) : (
        <div className="mt-3">
          <input className="nm-field" aria-label="List title" placeholder="Small things that helped this week" value={title} onChange={(e) => setTitle(e.target.value)} />
          <textarea className="nm-field nm-lined mt-2.5" aria-label="List items, one per line" placeholder={'One per line'} rows={5} value={items} onChange={(e) => setItems(e.target.value)} />
        </div>
      )}
      {kind === 'list' || !styling ? (
        <>
          <p className={label}>How are you feeling? (optional)</p>
          <div className="flex flex-wrap gap-2">
            {MOODS.map((m) => <Chip key={m} pressed={mood === m} className="min-h-11 text-[15px]" onClick={() => setMood(mood === m ? undefined : m)}>{m}</Chip>)}
          </div>
        </>
      ) : null}
      <p className="nm-muted m-0 mt-4 text-sm">Only people in {space?.title.split(',')[0] ?? 'this space'} see it. Hearts are private; nobody sees a total.</p>
      <Button className="mt-3 w-full" disabled={!ready} onClick={() => void post()}>{uploading ? 'Adding your photos…' : 'Post'}</Button>
    </div>
  );
}
