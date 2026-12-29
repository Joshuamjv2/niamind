import { useState, type ReactNode } from 'react';
import { EmojiButton, EmojiPanel, type Box } from './EmojiPanel';

/** The smiley under a box you write in, with anything else that belongs on its line, and the emojis when it's open. */
export function EmojiBar({
  into,
  children,
  className = 'mt-1',
}: {
  into: () => Box | null;
  children?: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div data-emojis className={className}>
      <div className="flex items-center gap-2">
        <EmojiButton open={open} onClick={() => setOpen(!open)} className="-ml-2.5" />
        {children}
      </div>
      {open ? (
        <EmojiPanel
          into={into}
          onClose={() => setOpen(false)}
          className="mt-1 h-80 rounded-[20px] border-[1.5px] border-ink bg-paper p-2.5"
        />
      ) : null}
    </div>
  );
}
