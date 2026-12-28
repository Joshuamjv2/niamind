import type { Room } from '@/data/api';
import { useCreate } from '@/features/create/createStore';
import { glyph } from '@/features/create/StartSheet';

/** Invite people to a room you can go into. To a private one, only its hosts can. */
export function InviteButton({ room, onInk, before }: { room: Room; onInk?: boolean; before?: () => void }) {
  const inviteTo = useCreate((s) => s.inviteTo);
  if (room.closing || (room.private && !room.code)) return null;
  return (
    <button
      type="button"
      onClick={() => {
        before?.();
        inviteTo(room);
      }}
      className={[
        'flex min-h-11 flex-none items-center gap-1.5 rounded-full border-[1.5px] px-3.5 text-[15px] font-bold [&_svg]:size-[19px]',
        onInk ? 'border-cream bg-transparent text-cream' : 'border-ink bg-mustard text-ink',
      ].join(' ')}
    >
      {glyph('M10 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM3 20c.7-3.5 3.3-5.5 7-5.5s6.3 2 7 5.5M19 8v6M16 11h6')}
      Invite
    </button>
  );
}
