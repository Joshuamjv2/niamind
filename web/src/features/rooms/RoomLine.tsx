import type { ReactNode } from 'react';
import type { Reaction, RoomMessage } from '@/data/api';
import { Avatar, PersonName } from '@/ui';
import { VoicePlayer } from '@/features/voice/VoicePlayer';
import { Emojied } from '@/features/emoji/Emojied';
import { plainEmojis, spoken } from '@/features/emoji/text';

const QUICK = ['❤️', '😂', '👍', '🙏', '😮'];
const said = (emoji: string) => spoken(plainEmojis(emoji).replaceAll(':', ''));

/** One message: a tap opens what you can do with it. Emojis people put on it sit under it, never as numbers. */
export function RoomLine({
  m,
  open,
  onOpen,
  onReact,
  onMore,
  canReact,
  children,
}: {
  m: RoomMessage;
  open: boolean;
  onOpen: () => void;
  onReact: (emoji: string, on: boolean) => void;
  /** all the emojis */
  onMore: () => void;
  canReact: boolean;
  /** the buttons */
  children: ReactNode;
}) {
  const mine = m.author.id === 'me';
  const on = m.reactions ?? [];
  const has = (e: string) => on.some((r) => r.emoji === e && r.mine);
  return (
    <div className={['flex items-end gap-2.5', mine ? 'justify-end' : ''].join(' ')}>
      {!mine ? <Avatar a={m.author.avatar} size={30} /> : null}
      <div className="max-w-[80%]">
        {!mine ? (
          <p className="m-0 mb-0.5 ml-1 text-xs font-bold text-muted">
            <PersonName p={m.author} />
          </p>
        ) : null}
        {m.voice ? (
          <div className={`mb-1 flex w-[250px] max-w-full items-center gap-1 ${mine ? 'ml-auto' : ''}`}>
            <div className="min-w-0 flex-1">
              <VoicePlayer voice={m.voice} />
            </div>
            {m.text ? null : (
              <button
                type="button"
                aria-label="More for this voice note"
                aria-expanded={open}
                onClick={onOpen}
                className="grid size-11 flex-none place-items-center bg-transparent text-xl font-bold text-muted"
              >
                ⋯
              </button>
            )}
          </div>
        ) : null}
        {m.text ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={onOpen}
            className={[
              'block w-fit max-w-full border-[1.5px] border-ink px-3.5 py-2 text-left text-base leading-snug text-ink',
              mine ? 'ml-auto rounded-[16px_16px_4px_16px] bg-mustard' : 'rounded-[16px_16px_16px_4px] bg-paper',
            ].join(' ')}
          >
            <Emojied text={m.text} still />
          </button>
        ) : null}
        {on.length ? (
          <ul
            aria-label="Emojis on this"
            className={['relative m-0 -mt-1.5 flex list-none flex-wrap p-0', mine ? 'justify-end' : ''].join(' ')}
          >
            {on.map((r) => (
              <OnIt key={r.emoji} r={r} still={!canReact} onTap={() => onReact(r.emoji, !r.mine)} />
            ))}
          </ul>
        ) : null}
        {m.pinned ? (
          <p className={['m-0 mx-1 mt-0.5 text-xs font-bold text-rust-deep', mine ? 'text-right' : ''].join(' ')}>
            Pinned
          </p>
        ) : null}
        {open ? (
          <div data-menu className="nm-pop mt-1.5">
            {on.length ? (
              <p className={['m-0 mx-1 mb-2 text-sm leading-snug text-muted', mine ? 'text-right' : ''].join(' ')}>
                {on.map((r) => (
                  <span key={r.emoji} className="mx-1 inline-block">
                    <Emojied text={r.emoji} still /> {r.by.join(', ')}
                  </span>
                ))}
              </p>
            ) : null}
            {canReact ? (
              <div
                role="group"
                aria-label="Put an emoji on it"
                className={['mb-2 flex', mine ? 'justify-end' : ''].join(' ')}
              >
                {QUICK.map((e) => (
                  <button
                    key={e}
                    type="button"
                    aria-label={e}
                    aria-pressed={has(e)}
                    onClick={() => onReact(e, !has(e))}
                    className={`grid h-11 w-11 min-w-0 place-items-center rounded-full p-0 text-[25px] leading-none ${has(e) ? 'bg-butter' : 'bg-transparent'}`}
                  >
                    {e}
                  </button>
                ))}
                <button
                  type="button"
                  aria-label="Another emoji"
                  onClick={onMore}
                  className="grid h-11 w-11 min-w-0 place-items-center rounded-full bg-transparent p-0 text-ink"
                >
                  <span
                    aria-hidden="true"
                    className="grid size-[27px] place-items-center rounded-full border-[1.5px] border-dashed border-ink text-lg font-bold leading-none"
                  >
                    +
                  </span>
                </button>
              </div>
            ) : null}
            <div className={['flex flex-wrap gap-2', mine ? 'justify-end' : ''].join(' ')}>{children}</div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** A tap puts the same one on, or takes yours off. The finger gets 44px; the eye gets a small chip. */
function OnIt({ r, still, onTap }: { r: Reaction; still: boolean; onTap: () => void }) {
  return (
    <li>
      <button
        type="button"
        disabled={still}
        aria-pressed={r.mine}
        aria-label={`${said(r.emoji)}, from ${r.by.join(', ')}`}
        onClick={onTap}
        className="-my-1 grid min-h-11 min-w-10 place-items-center bg-transparent p-0"
      >
        <span
          className={`grid h-7 min-w-9 place-items-center rounded-full border-[1.5px] border-ink px-1.5 text-[17px] leading-none ${r.mine ? 'bg-butter' : 'bg-paper'}`}
        >
          <Emojied text={r.emoji} still />
        </span>
      </button>
    </li>
  );
}
