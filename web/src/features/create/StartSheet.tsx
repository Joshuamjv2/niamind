import type { ReactNode } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Sheet } from '@/ui';
import { useUi } from '@/lib/ui-store';
import { useRoomUi } from '@/features/rooms/roomStore';
import { useCreate } from './createStore';

/** One row: a small coloured icon, its name and a few words. Compact, so the whole list fits on any phone. */
export function Tile({
  title,
  sub,
  bg,
  onClick,
  icon,
}: {
  title: string;
  sub: string;
  bg: string;
  onClick: () => void;
  icon: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[52px] w-full items-center gap-3 rounded-[14px] bg-transparent px-1 py-1 text-left text-ink active:bg-ink/5"
    >
      <span
        aria-hidden="true"
        className={`grid size-10 flex-none place-items-center rounded-xl border-[1.5px] border-ink ${bg}`}
      >
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block text-[16px] font-bold leading-tight">{title}</span>
        <span className="block truncate text-[13px] text-muted">{sub}</span>
      </span>
    </button>
  );
}

export const glyph = (d: string) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d={d} />
  </svg>
);

/** "Start something": everything you can begin, from anywhere, behind the + button. */
export function StartSheet() {
  const { menuOpen, closeMenu, startSpace, pause, invite } = useCreate();
  const { compose, startRoom } = useRoomUi();
  const setNotebook = useUi((s) => s.setNotebook);
  const navigate = useNavigate();
  const then = (fn: () => void) => () => {
    closeMenu();
    fn();
  };
  return (
    <Sheet open={menuOpen} onClose={closeMenu} title="Start something">
      <div className="flex flex-col">
        <Tile
          bg="bg-mustard"
          title="Post to a space"
          sub="Words, photos, a list or a recording"
          icon={glyph('M4 5h16v11H9l-5 4zM8 9h8M8 12h5')}
          onClick={then(() => compose())}
        />
        <Tile
          bg="bg-sand"
          title="Write"
          sub="A page, just for you"
          icon={glyph('M4 20l1.2-4.6L16.8 3.8a2 2 0 0 1 2.8 2.8L8 18.2 4 20z')}
          onClick={then(() => setNotebook(true))}
        />
        <Tile
          bg="bg-mint"
          title="Your journal"
          sub="Notebook, notes, to-dos and album"
          icon={glyph('M6 3h11a2 2 0 0 1 2 2v16H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8 3v18')}
          onClick={then(() => void navigate({ to: '/journal' }))}
        />
        <Tile
          bg="bg-peach"
          title="Letter"
          sub="To one person"
          icon={glyph('M3 6h18v12H3zM3 7l9 7 9-7')}
          onClick={then(() => void navigate({ to: '/letters/new' }))}
        />
        <Tile
          bg="bg-mint"
          title="Invite someone"
          sub="With a letter or a link"
          icon={glyph('M10 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM3 20c.7-3.5 3.3-5.5 7-5.5s6.3 2 7 5.5M19 8v6M16 11h6')}
          onClick={then(() => invite(''))}
        />
        <Tile
          bg="bg-lavender"
          title="Pause"
          sub="One quiet minute"
          icon={glyph('M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z')}
          onClick={pause}
        />
        <Tile
          bg="bg-paper"
          title="A space"
          sub="Start a new community"
          icon={glyph('M4 10l8-6 8 6v9H4zM10 19v-5h4v5')}
          onClick={startSpace}
        />
        <Tile
          bg="bg-butter"
          title="Open a room"
          sub="Host a small, live room. You set the size"
          icon={glyph(
            'M8 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c.6-3 2.6-5 5-5s4.4 2 5 5M11 20c.6-3 2.6-5 5-5s4.4 2 5 5',
          )}
          onClick={then(() => startRoom())}
        />
      </div>
    </Sheet>
  );
}
