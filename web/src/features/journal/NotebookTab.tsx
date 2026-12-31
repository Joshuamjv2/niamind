import { splitPrompt } from './prompts';
import { useEffect, useRef, useState } from 'react';
import { EmojiBar } from '@/features/emoji/EmojiBar';
import { Emojied } from '@/features/emoji/Emojied';
import { useToBox, useWithCodes } from '@/features/emoji/data';
import { Button, useToast } from '@/ui';
import { draftRepo, isToday, journalRepo, type Draft, type JournalPage, useLiveQuery } from '@/data/journal/book';
import { clip, pageDate } from './dates';
import { FRESH, useWriting } from './draftStore';
import { DEFAULT_LOOK, isDefaultLook, keepLook, type Look } from './look';
import { LookPicker } from './LookPicker';
import { StyledPage, StyledTextarea } from './StyledPage';
import { VoiceRecorder } from '@/features/voice/VoiceRecorder';
import { VoicePlayer } from '@/features/voice/VoicePlayer';
import { dropVoice } from '@/features/voice/drop';
import { useRoomUi } from '@/features/rooms/roomStore';

/** Pages you write: "New page", drafts waiting, and every page you have kept (newest first). */
/** A page's words. One saved from Home shows the question it answered first, in bold, then the answer. */
function PageText({ page: p }: { page: JournalPage }) {
  const { prompt, rest } = splitPrompt(p.text);
  return (
    <div className="mt-1.5">
      {prompt ? <p className="m-0 mb-2 text-[15px] font-bold leading-snug">{prompt}</p> : null}
      {rest ? (
        isDefaultLook(p.look) || !p.look ? (
          <p className="m-0 whitespace-pre-wrap text-[17px] leading-normal">
            <Emojied text={rest} />
          </p>
        ) : (
          <StyledPage text={rest} look={p.look} />
        )
      ) : null}
    </div>
  );
}

export function NotebookTab() {
  const say = useToast((s) => s.say);
  const compose = useRoomUi((s) => s.compose);
  const { writing, text, look, styling, voice, safe, set } = useWriting();
  const drafts = useLiveQuery(() => draftRepo.list(), [], [] as Draft[]).filter((d) => d.id !== safe);
  const pages = useLiveQuery(() => journalRepo.recent(500), [], [] as JournalPage[]);
  const empty = text.trim() === '' && !voice;
  // only today's pages can be changed; earlier days are kept as written
  const codes = useWithCodes();
  const toBox = useToBox();
  const page = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState<string | null>(null);
  // going on with a draft: from where its words end
  useEffect(() => {
    const t = writing ? page.current?.querySelector('textarea') : null;
    t?.setSelectionRange(t.value.length, t.value.length);
  }, [writing]);

  return (
    <div>
      {!writing ? <Button onClick={() => set({ writing: true })}>New page</Button> : null}
      {writing ? (
        <div ref={page} className="nm-pop">
          <StyledTextarea
            look={look}
            aria-label="Write a page"
            rows={8}
            placeholder="Start anywhere."
            value={text}
            onChange={(e) => set({ text: e.target.value })}
            autoFocus
          />
          <EmojiBar into={() => page.current?.querySelector('textarea') ?? null}>
            <button
              type="button"
              aria-expanded={styling}
              onClick={() => set({ styling: !styling })}
              className="flex min-h-11 items-center gap-2 bg-transparent p-0 text-[15px] font-bold text-link"
            >
              {styling ? 'Done styling' : 'Make it yours'}
            </button>
          </EmojiBar>
          {styling ? <LookPicker look={look} onChange={(l) => set({ look: l })} /> : null}
          <div className="mt-2">
            {voice ? (
              <VoicePlayer
                voice={voice}
                onRemove={() => {
                  void dropVoice(voice);
                  set({ voice: undefined });
                }}
              />
            ) : (
              <VoiceRecorder label="Add a voice note" onDone={(v) => set({ voice: v })} />
            )}
          </div>
          <div className="mt-3.5 flex flex-wrap gap-2.5">
            <Button
              disabled={empty}
              onClick={async () => {
                await journalRepo.add(codes(text), null, keepLook(look), voice);
                set(FRESH);
                say('Saved to your notebook. Private to you.');
              }}
            >
              Save page
            </Button>
            <Button
              variant="secondary"
              disabled={empty}
              onClick={async () => {
                await draftRepo.add(codes(text), keepLook(look), voice);
                set(FRESH);
                say('Draft saved. It’s waiting in your notebook.');
              }}
            >
              Save draft
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                if (voice) void dropVoice(voice);
                set(FRESH);
              }}
            >
              Discard
            </Button>
          </div>
        </div>
      ) : null}

      {drafts.length > 0 ? (
        <div className="mt-5">
          <p className="nm-label mb-2 text-[22px]">drafts</p>
          {drafts.map((d) => (
            <div key={d.id} className="mb-2.5 rounded-[14px] border-2 border-dashed border-ink bg-paper px-3.5 py-3">
              <p className="m-0 text-base leading-snug">
                {d.text ? <Emojied text={clip(d.text, 80)} /> : 'A voice note'}
                {d.text && d.voice ? ' · with a voice note' : ''}
              </p>
              <div className="mt-0.5 flex gap-4">
                <button
                  type="button"
                  className="min-h-11 bg-transparent p-0 text-[15px] font-bold text-link"
                  onClick={async () => {
                    set({
                      writing: true,
                      text: toBox(d.text),
                      look: d.look ?? { ...DEFAULT_LOOK },
                      styling: false,
                      voice: d.voice,
                    });
                    await draftRepo.remove(d.id);
                  }}
                >
                  Keep writing
                </button>
                <button
                  type="button"
                  className="min-h-11 bg-transparent p-0 text-[15px] font-semibold text-muted"
                  onClick={async () => {
                    await draftRepo.remove(d.id);
                    say('Draft discarded.');
                  }}
                >
                  Discard
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      <div className="mt-5">
        {pages.map((p) => (
          <article key={p.id} className="nm-line py-3.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <p className="nm-label text-[22px]">{pageDate(p.date)}</p>
              {p.look?.mood ? (
                <span className="rounded-full border-[1.5px] border-ink bg-paper px-2.5 py-px text-[13px] font-bold">
                  Feeling {p.look.mood.toLowerCase()}
                </span>
              ) : null}
            </div>
            {p.ctx ? <p className="nm-muted m-0 mt-0.5 text-[13px] font-bold">In “{p.ctx.title}”</p> : null}
            {editing === p.id ? (
              <PageEditor page={p} onDone={() => setEditing(null)} />
            ) : p.text ? (
              <PageText page={p} />
            ) : null}
            {p.voice ? (
              <div className="mt-2">
                <VoicePlayer voice={p.voice} />
              </div>
            ) : null}
            {editing === p.id ? null : (
              <div className="flex gap-4">
                {isToday(p.date) ? (
                  <button
                    type="button"
                    onClick={() => setEditing(p.id)}
                    aria-label={`Edit the page from ${pageDate(p.date)}`}
                    className="min-h-11 bg-transparent p-0 text-sm font-bold text-link"
                  >
                    Edit
                  </button>
                ) : null}
                {p.text || p.voice ? (
                  <button
                    type="button"
                    onClick={() =>
                      compose(null, {
                        text: p.text,
                        look: p.look ?? DEFAULT_LOOK,
                        ...(p.voice ? { voice: p.voice } : {}),
                      })
                    }
                    aria-label={`Post the page from ${pageDate(p.date)} to a space`}
                    className="min-h-11 bg-transparent p-0 text-sm font-bold text-link"
                  >
                    Post it
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    if (p.voice) void dropVoice(p.voice);
                    void journalRepo.remove(p.id);
                  }}
                  aria-label={`Delete the page from ${pageDate(p.date)}`}
                  className="min-h-11 bg-transparent p-0 text-sm font-semibold text-muted underline"
                >
                  Delete
                </button>
              </div>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}

/** Changing one of today's pages: its words and its look. */
function PageEditor({ page, onDone }: { page: JournalPage; onDone: () => void }) {
  const say = useToast((s) => s.say);
  const codes = useWithCodes();
  const toBox = useToBox();
  const area = useRef<HTMLDivElement>(null);
  const [text, setText] = useState(() => toBox(page.text));
  const [look, setLook] = useState<Look>(page.look ?? { ...DEFAULT_LOOK });
  const [styling, setStyling] = useState(false);
  return (
    <div ref={area} className="mt-1.5">
      <StyledTextarea
        look={look}
        aria-label="Change this page"
        rows={6}
        value={text}
        onChange={(e) => setText(e.target.value)}
        autoFocus
      />
      <EmojiBar into={() => area.current?.querySelector('textarea') ?? null}>
        <button
          type="button"
          aria-expanded={styling}
          onClick={() => setStyling((v) => !v)}
          className="flex min-h-11 items-center gap-2 bg-transparent p-0 text-[15px] font-bold text-link"
        >
          {styling ? 'Done styling' : 'Make it yours'}
        </button>
      </EmojiBar>
      {styling ? <LookPicker look={look} onChange={setLook} /> : null}
      <div className="mt-3 flex flex-wrap gap-2.5">
        <Button
          disabled={!text.trim() && !page.voice}
          onClick={async () => {
            const kept = keepLook(look);
            if (await journalRepo.edit(page.id, { text: codes(text), ...(kept ? { look: kept } : {}) }))
              say('Page saved.');
            else say('Only today’s pages can be changed.');
            onDone();
          }}
        >
          Save page
        </Button>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
