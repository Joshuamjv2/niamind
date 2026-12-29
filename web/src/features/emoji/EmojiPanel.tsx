import { useDeferredValue, useEffect, useRef, useState } from 'react';
import { CloseIcon } from '@/app/shell/icons';
import { Button } from '@/ui';
import type { MadeEmoji } from '@/data/api/emojis';
import { EmojiPicture } from './Emojied';
import { useEmojiSheet, useLibrary } from './data';
import { letterFor } from './inBox';
import { spoken, tidyName, typeInto } from './text';

/** [emoji, name, other words], by kind. A big list, so it's only fetched when someone opens the emojis. */
type Usual = [string, string, string][];
let kept: Usual[] | null = null;
function useUsual(): Usual[] {
  const [all, setAll] = useState(kept ?? []);
  useEffect(() => {
    if (kept) return;
    let here = true;
    void import('./usual.json').then((m) => {
      kept = m.default as unknown as Usual[];
      if (here) setAll(kept);
    });
    return () => void (here = false);
  }, []);
  return all;
}
const KINDS = ['Faces', 'People', 'Animals', 'Food', 'Places', 'Fun', 'Things', 'Signs', 'Flags'];
const cell = 'grid aspect-square min-h-11 place-items-center rounded-xl bg-transparent text-[27px] leading-none';

export type Box = HTMLInputElement | HTMLTextAreaElement;

/** The smiley that opens the emojis. */
export function EmojiButton({
  open,
  onClick,
  className = '',
}: {
  open: boolean;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label="Emojis"
      aria-expanded={open}
      onClick={onClick}
      className={`grid size-11 flex-none place-items-center rounded-full text-ink ${open ? 'bg-butter' : 'bg-transparent'} ${className}`}
    >
      <svg
        aria-hidden="true"
        width="24"
        height="24"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M8.5 14.3c1.8 2.3 5.2 2.3 7 0M9 9.5h.01M15 9.5h.01" />
      </svg>
    </button>
  );
}

/**
 * Yours first, then the usual ones; one search finds both. A tap puts it where you were typing, or gives it to
 * `pick` (written the way it's kept). The ✕ or Escape puts it away.
 */
export function EmojiPanel({
  into,
  pick,
  onClose,
  className = '',
}: {
  into?: () => Box | null;
  pick?: (emoji: string) => void;
  onClose: () => void;
  className?: string;
}) {
  const panel = useRef<HTMLElement>(null);
  const shut = useRef(onClose);
  useEffect(() => void (shut.current = onClose));
  // under a comment or a post box it would open below the screen
  useEffect(() => void panel.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }), []);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const top = [...document.querySelectorAll('dialog[open]')].at(-1);
      if (top && !top.contains(panel.current)) return; // a sheet over the emojis goes first
      e.preventDefault(); // and the sheet they're in stays
      e.stopPropagation();
      shut.current();
    };
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  }, []);
  const lib = useLibrary();
  const usual = useUsual();
  const { make, openMade, openUsual } = useEmojiSheet();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState(0);
  const [editing, setEditing] = useState(false);
  const t = useDeferredValue(q.trim().toLowerCase());
  const put = (what: string) => (pick ? pick(what) : typeInto(into?.() ?? null, what));
  const putMade = (e: MadeEmoji) => put(pick ? `:${e.name}~${e.code}:` : letterFor(e));
  const yours = lib?.emojis ?? [];
  const names = lib?.names ?? {};
  const asName = tidyName(t);

  const mine = t ? yours.filter((e) => e.name.includes(asName || t)) : [];
  // names that start with it first, then any mention
  const usualFound = t
    ? usual
        .flat()
        .map(([emoji, name, words]) => {
          const own = names[emoji];
          const at =
            own && asName && own.includes(asName)
              ? 0
              : name.startsWith(t)
                ? 1
                : ` ${name}`.includes(` ${t}`)
                  ? 2
                  : ` ${words}`.includes(` ${t}`)
                    ? 3
                    : 9;
          return { emoji, name: own ? spoken(own) : name, own: !!own, usualName: name, at };
        })
        .filter((e) => e.at < 9)
        .sort((a, b) => a.at - b.at)
        .slice(0, 30)
    : [];

  return (
    <section ref={panel} aria-label="Emojis" className={`flex min-h-0 scroll-my-3 flex-col ${className}`}>
      <div className="flex flex-none items-center gap-2">
        <input
          type="search"
          className="nm-field min-w-0 flex-1"
          aria-label="Find an emoji"
          placeholder="Find an emoji"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.preventDefault();
          }}
        />
        <Button type="button" className="flex-none px-4" onClick={() => make((e) => putMade(e))}>
          Make one
        </Button>
        <button
          type="button"
          aria-label="Close emojis"
          onClick={onClose}
          className="-mr-1.5 grid size-11 flex-none place-items-center rounded-full bg-transparent text-ink"
        >
          <CloseIcon size={18} />
        </button>
      </div>
      <div className="nm-scroll mt-1.5 min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {t ? (
          <ul className="m-0 list-none p-0">
            {mine.map((e) => (
              <Found key={e.code} name={spoken(e.name)} yours onPick={() => putMade(e)} onMore={() => openMade(e.code)}>
                <EmojiPicture url={e.url} name="" className="size-[30px]" />
              </Found>
            ))}
            {usualFound.map((e) => (
              <Found
                key={e.emoji}
                name={e.name}
                yours={e.own}
                onPick={() => put(e.emoji)}
                onMore={() => openUsual({ emoji: e.emoji, name: e.usualName })}
              >
                {e.emoji}
              </Found>
            ))}
            {!mine.length && !usualFound.length && usual.length ? (
              <li className="py-3 text-[15px] text-muted">None like that.</li>
            ) : null}
          </ul>
        ) : (
          <>
            {yours.length ? (
              <>
                <div className="flex items-center justify-between">
                  <h3 className="nm-heading m-0">Yours</h3>
                  <button
                    type="button"
                    aria-pressed={editing}
                    onClick={() => setEditing(!editing)}
                    className="min-h-11 bg-transparent px-1 text-[15px] font-bold text-link"
                  >
                    {editing ? 'Done' : 'Edit'}
                  </button>
                </div>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(46px,1fr))]">
                  {yours.map((e) => (
                    <button
                      key={e.code}
                      type="button"
                      aria-label={editing ? `Edit ${spoken(e.name)}` : spoken(e.name)}
                      onClick={() => (editing ? openMade(e.code) : putMade(e))}
                      className={
                        cell + (editing ? ' outline-dashed outline-[1.5px] -outline-offset-4 outline-ink/40' : '')
                      }
                    >
                      <EmojiPicture url={e.url} name="" className="size-[30px]" />
                    </button>
                  ))}
                </div>
              </>
            ) : null}
            <div
              role="group"
              aria-label="Kinds"
              className="nm-scroll sticky top-0 z-10 mt-1 flex justify-between gap-0.5 overflow-x-auto bg-inherit"
            >
              {usual.map((list, i) => (
                <button
                  key={KINDS[i]}
                  type="button"
                  aria-label={KINDS[i]}
                  aria-pressed={i === kind}
                  onClick={() => setKind(i)}
                  className={`grid h-11 min-w-8 flex-1 place-items-center border-b-[3px] bg-transparent p-0 text-[19px] leading-none ${i === kind ? 'border-rust' : 'border-transparent opacity-60'}`}
                >
                  {list[0]![0]}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(46px,1fr))]">
              {(usual[kind] ?? []).map(([emoji, name]) => (
                <button
                  key={emoji}
                  type="button"
                  aria-label={names[emoji] ? spoken(names[emoji]) : name}
                  onClick={() => put(emoji)}
                  className={cell}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function Found({
  name,
  yours,
  onPick,
  onMore,
  children,
}: {
  name: string;
  yours?: boolean;
  onPick: () => void;
  onMore: () => void;
  children: React.ReactNode;
}) {
  return (
    <li className="flex items-center border-t border-dashed border-line first:border-t-0">
      <button
        type="button"
        onClick={onPick}
        className="flex min-h-12 min-w-0 flex-1 items-center gap-3 bg-transparent p-0 text-left text-ink"
      >
        <span className="grid w-9 flex-none place-items-center text-[27px] leading-none">{children}</span>
        <span className="min-w-0 flex-1 truncate font-bold">{name}</span>
        {yours ? <span className="flex-none rounded-full bg-mint px-2.5 py-1 text-[13px] font-bold">Yours</span> : null}
      </button>
      <button
        type="button"
        aria-label={`More for ${name}`}
        onClick={onMore}
        className="grid size-11 flex-none place-items-center bg-transparent text-xl font-bold text-muted"
      >
        ⋯
      </button>
    </li>
  );
}
