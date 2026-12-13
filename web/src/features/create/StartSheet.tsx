import type { ReactNode } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Sheet } from '@/ui';
import { useUi } from '@/lib/ui-store';
import { useRoomUi } from '@/features/rooms/roomStore';
import { useCreate } from './createStore';

function Tile({ title, sub, bg, wide, onClick, icon }: { title: string; sub: string; bg: string; wide?: boolean; onClick: () => void; icon: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={['nm-press flex rounded-[18px] border-[1.5px] border-ink p-3.5 text-left text-ink shadow-[3px_3px_0_var(--color-shadow)]', wide ? 'col-span-2 items-center gap-3.5' : 'flex-col items-start gap-1.5', bg].join(' ')}
    >
      <span aria-hidden="true" className="grid size-11 flex-none place-items-center rounded-xl border-[1.5px] border-ink bg-paper">{icon}</span>
      <span>
        <span className="block text-[17px] font-bold leading-tight">{title}</span>
        <span className="block text-sm text-muted">{sub}</span>
      </span>
    </button>
  );
}

const i = (d: string) => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;

/** "Start something": everything you can begin, from anywhere, behind the + button. */
export function StartSheet() {
  const { menuOpen, closeMenu, startSpace, pause } = useCreate();
  const { compose, startRoom } = useRoomUi();
  const setNotebook = useUi((s) => s.setNotebook);
  const navigate = useNavigate();
  const then = (fn: () => void) => () => {
    closeMenu();
    fn();
  };
  return (
    <Sheet open={menuOpen} onClose={closeMenu} title="Start something">
      <div className="mt-1 grid grid-cols-2 gap-3.5 pb-1">
        <Tile wide bg="bg-mustard" title="Post to a space" sub="Words, photos, a list or a recording" icon={i('M4 5h16v11H9l-5 4zM8 9h8M8 12h5')} onClick={then(() => compose())} />
        <Tile bg="bg-sand" title="Write" sub="Just for you" icon={i('M4 20l1.2-4.6L16.8 3.8a2 2 0 0 1 2.8 2.8L8 18.2 4 20z')} onClick={then(() => setNotebook(true))} />
        <Tile bg="bg-peach" title="Letter" sub="To one person" icon={i('M3 6h18v12H3zM3 7l9 7 9-7')} onClick={then(() => void navigate({ to: '/letters/new' }))} />
        <Tile bg="bg-lavender" title="Pause" sub="One quiet minute" icon={i('M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z')} onClick={pause} />
        <Tile bg="bg-mint" title="A space" sub="Start a new community" icon={i('M4 10l8-6 8 6v9H4zM10 19v-5h4v5')} onClick={startSpace} />
        <Tile wide bg="bg-butter" title="Open a room" sub="Host a small, live room. You set the size" icon={i('M8 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c.6-3 2.6-5 5-5s4.4 2 5 5M11 20c.6-3 2.6-5 5-5s4.4 2 5 5')} onClick={then(() => startRoom())} />
      </div>
    </Sheet>
  );
}
