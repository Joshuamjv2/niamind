import { useRef, useState } from 'react';
import { EmojiBar } from '@/features/emoji/EmojiBar';
import { Emojied } from '@/features/emoji/Emojied';
import { useWithCodes } from '@/features/emoji/data';
import { useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { Button, Chip, Sheet, useToast } from '@/ui';
import { journalRepo, type JournalPage, useLiveQuery } from '@/data/journal/book';
import { useJournal } from '@/data/journal/keeper';
import { OpenLock } from '@/features/journal/JournalLock';
import { useUi } from '@/lib/ui-store';
import { clip, pageDate } from '@/features/journal/dates';
import { DEFAULT_LOOK, keepLook, type Look } from '@/features/journal/look';
import { LookPicker } from '@/features/journal/LookPicker';
import { StyledTextarea } from '@/features/journal/StyledPage';
import { VoiceRecorder } from '@/features/voice/VoiceRecorder';
import { VoicePlayer } from '@/features/voice/VoicePlayer';
import { dropVoice } from '@/features/voice/drop';
import type { VoiceRef } from '@/data/journal/book';

/** The pen opens this over whatever you are doing: write a quick page, or look at the latest. The full journal is one tap away. */
export function NotebookSheet() {
  const open = useUi((s) => s.notebookOpen);
  const setOpen = useUi((s) => s.setNotebook);
  const room = useUi((s) => s.notebookRoom);
  const qc = useQueryClient();
  const say = useToast((s) => s.say);
  const navigate = useNavigate();
  const locked = useJournal((s) => s.status === 'locked');
  const codes = useWithCodes();
  const page = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<'write' | 'notes'>('write');
  const [text, setText] = useState('');
  const [look, setLook] = useState<Look>({ ...DEFAULT_LOOK });
  const [styling, setStyling] = useState(false);
  const [voice, setVoice] = useState<VoiceRef | undefined>();
  const pages = useLiveQuery(() => journalRepo.recent(6), [], [] as JournalPage[]);
  const { data: circle } = useQuery({ queryKey: qk.circle, queryFn: api.circle, enabled: open });
  const names = (circle?.friends ?? []).map((f) => f.name).slice(0, 8);
  const mentioned = names.filter((n) => text.includes('@' + n));

  if (locked)
    return (
      <Sheet open={open} onClose={() => setOpen(false)} title="Notebook">
        <OpenLock />
      </Sheet>
    );
  return (
    <Sheet open={open} onClose={() => setOpen(false)} title="Notebook" size="tall">
      <p className="nm-muted mb-2.5 mt-0 text-sm leading-snug">
        {room ? `In “${room.title}”. ` : ''}Private to you. Never shown to anyone unless you share it.
      </p>
      <div className="mb-3 flex gap-2">
        <Chip pressed={view === 'write'} className="min-h-11 flex-1 text-base" onClick={() => setView('write')}>
          Write
        </Chip>
        <Chip pressed={view === 'notes'} className="min-h-11 flex-1 text-base" onClick={() => setView('notes')}>
          Recent
        </Chip>
      </div>

      {view === 'write' ? (
        <div ref={page}>
          <StyledTextarea
            look={look}
            aria-label="Write a note"
            rows={6}
            placeholder="Write anything. It’s yours."
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <EmojiBar into={() => page.current?.querySelector('textarea') ?? null}>
            <button
              type="button"
              aria-expanded={styling}
              onClick={() => setStyling((v) => !v)}
              className="flex min-h-11 items-center bg-transparent p-0 text-[15px] font-bold text-link"
            >
              {styling ? 'Done styling' : 'Make it yours'}
            </button>
          </EmojiBar>
          {styling ? <LookPicker look={look} onChange={setLook} /> : null}
          <div className="mt-2">
            {voice ? (
              <VoicePlayer
                voice={voice}
                onRemove={() => {
                  void dropVoice(voice);
                  setVoice(undefined);
                }}
              />
            ) : (
              <VoiceRecorder label="Add a voice note" onDone={setVoice} />
            )}
          </div>
          {names.length > 0 ? (
            <div className="nm-scroll mt-2.5 flex gap-2 overflow-x-auto pb-1">
              {names.map((n) => (
                <Chip
                  key={n}
                  pressed={text.includes('@' + n)}
                  className="min-h-10 text-sm"
                  onClick={() => setText((cur) => cur + (cur && !/\s$/.test(cur) ? ' ' : '') + '@' + n + ' ')}
                >
                  @{n}
                </Chip>
              ))}
            </div>
          ) : null}
          <p className="nm-muted m-0 mt-2 text-[13px] leading-snug">
            {mentioned.length
              ? `${mentioned.join(' and ')} won’t be told. Private notes never notify anyone.`
              : 'Tap a name to mention them. Private notes never notify anyone.'}
          </p>
          <Button
            className="mt-3.5 min-h-[50px] w-full text-base"
            disabled={!text.trim() && !voice}
            onClick={async () => {
              await journalRepo.add(
                codes(text),
                room ? { roomId: room.id, title: room.title } : null,
                keepLook(look),
                voice,
              );
              setText('');
              setVoice(undefined);
              setLook({ ...DEFAULT_LOOK });
              setStyling(false);
              say('Saved to your notebook. Private to you.');
            }}
          >
            Save to my notebook
          </Button>
          {room?.share ? (
            <Button
              variant="secondary"
              className="mt-2.5 w-full"
              disabled={!text.trim()}
              onClick={async () => {
                await journalRepo.add(codes(text), { roomId: room.id, title: room.title }, keepLook(look));
                setText('');
                try {
                  await api.shareRoomNote(codes(text));
                } catch {
                  say('Saved to your notebook, but it couldn’t be shared.');
                  return;
                }
                await qc.invalidateQueries({ queryKey: qk.room(room.id) });
                say('Saved, and shared in the room. Everyone keeps only their own copy when it closes.');
              }}
            >
              Save and share to this room
            </Button>
          ) : null}
        </div>
      ) : (
        <div>
          {pages.length === 0 ? (
            <p className="nm-muted m-0 my-1.5 text-[15px]">Nothing yet. Write something in the other tab.</p>
          ) : null}
          {pages.map((p) => (
            <article key={p.id} className="nm-line py-3">
              <p className="nm-label text-xl">{pageDate(p.date)}</p>
              {p.ctx ? <p className="nm-muted m-0 mt-px text-[13px] font-bold">From “{p.ctx.title}”</p> : null}
              {p.text ? (
                <p className="m-0 mt-1 whitespace-pre-wrap text-base leading-snug">
                  <Emojied text={clip(p.text, 140)} />
                </p>
              ) : null}
              {p.voice ? (
                <div className="mt-1.5">
                  <VoicePlayer voice={p.voice} />
                </div>
              ) : null}
            </article>
          ))}
          <button
            type="button"
            className="mt-2 block min-h-11 bg-transparent p-0 text-base font-bold text-link"
            onClick={() => {
              setOpen(false);
              void navigate({ to: '/journal', search: { tab: 'notebook' } });
            }}
          >
            Open the full journal →
          </button>
        </div>
      )}
    </Sheet>
  );
}
