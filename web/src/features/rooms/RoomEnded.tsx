import { useNavigate } from '@tanstack/react-router';
import { Emojied } from '@/features/emoji/Emojied';
import { book, type JournalPage, useLiveQuery } from '@/data/journal/book';
import { useUi } from '@/lib/ui-store';
import { RoomsBlock } from './RoomsBlock';
import { useRoomUi } from './roomStore';

/** What we still know about a room once it has gone: enough to say which room it was, and where it lived. */
export type EndedRoom = { id: string; title: string; spaceId: string; spaceName: string; hosts?: string[] };

const SEEN = 'niamind.roomsSeen';

/** Rooms you have been in, remembered on this device, so a link to one that has closed can still say which it was. */
export function rememberRoom(r: EndedRoom) {
  try {
    const all = JSON.parse(localStorage.getItem(SEEN) ?? '{}') as Record<string, EndedRoom & { at: number }>;
    all[r.id] = { ...r, at: Date.now() };
    const kept = Object.values(all)
      .sort((a, b) => b.at - a.at)
      .slice(0, 30);
    localStorage.setItem(SEEN, JSON.stringify(Object.fromEntries(kept.map((x) => [x.id, x]))));
  } catch {
    /* private window or full storage: the closed page just says less */
  }
}

export function recalledRoom(id: string): EndedRoom | null {
  try {
    const all = JSON.parse(localStorage.getItem(SEEN) ?? '{}') as Record<string, EndedRoom>;
    return all[id] ?? null;
  } catch {
    return null;
  }
}

const inSpace = (r: EndedRoom | null) => (r && r.spaceId !== 'open' && r.spaceName ? r.spaceName : null);

/** You stayed until the room closed: a quiet ending, what you took with you, and the way back to its space. */
export function RoomClosedForYou({ room }: { room: EndedRoom }) {
  const navigate = useNavigate();
  const startRoom = useRoomUi((s) => s.startRoom);
  const setNotebook = useUi((s) => s.setNotebook);
  const notes = useLiveQuery(
    () => book.journal.toArray().filter((p) => p.ctx?.roomId === room.id),
    [room.id],
    [] as JournalPage[],
  );
  const space = inSpace(room);
  const last = notes.at(-1);
  return (
    <div
      className="fixed inset-0 z-50 flex flex-col overflow-y-auto"
      style={{ background: '#1B2240', color: '#FCF4E7' }}
      role="status"
    >
      <div className="mx-auto my-auto w-full max-w-md px-6 py-8">
        <p className="m-0 font-hand text-[30px] leading-none" style={{ color: '#F5C242' }}>
          the room has closed
        </p>
        <h1 className="m-0 mt-2.5 font-display text-[34px] font-extrabold leading-[1.05] tracking-tight">
          {room.title}
        </h1>
        <p className="m-0 mt-2 text-base" style={{ color: '#C9CBD6' }}>
          {[
            space,
            room.hosts?.length ? `hosted by ${room.hosts.map((n) => (n === 'You' ? 'you' : n)).join(' and ')}` : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <p className="m-0 mt-6 text-[19px] leading-snug">Thank you for staying until the end.</p>
        {last ? (
          <div
            className="mt-5 rounded-[18px] border-[1.5px] border-dashed px-4 py-3.5"
            style={{ borderColor: 'rgba(252,244,231,.45)' }}
          >
            <p className="m-0 text-[12px] font-extrabold uppercase tracking-[0.1em]" style={{ color: '#C9CBD6' }}>
              You took with you
            </p>
            <p className="m-0 mt-2 line-clamp-3 font-hand text-[22px] leading-tight">
              <Emojied text={last.text} still />
            </p>
            {notes.length > 1 ? (
              <p className="m-0 mt-1.5 text-[15px]" style={{ color: '#C9CBD6' }}>
                {notes.length} notes in your notebook
              </p>
            ) : null}
          </div>
        ) : null}
        <button
          type="button"
          onClick={() =>
            void navigate(space ? { to: '/out-there', search: { space: room.spaceId } as never } : { to: '/out-there' })
          }
          className="nm-press mt-7 flex min-h-[52px] w-full items-center justify-center rounded-full border-[1.5px] font-extrabold text-white"
          style={{ background: '#1C8174', borderColor: '#FCF4E7' }}
        >
          {space ? `Back to ${space}` : 'Back to your spaces'}
        </button>
        <button
          type="button"
          onClick={() => setNotebook(true)}
          className="mt-3 flex min-h-[52px] w-full items-center justify-center rounded-full border-[1.5px] bg-transparent font-extrabold"
          style={{ borderColor: '#FCF4E7', color: '#FCF4E7' }}
        >
          Open your notebook
        </button>
        <button
          type="button"
          onClick={() => startRoom(space ? room.spaceId : null)}
          className="mt-2 flex min-h-12 w-full items-center justify-center bg-transparent font-extrabold underline"
          style={{ color: '#FCF4E7' }}
        >
          Open a room
        </button>
      </div>
    </div>
  );
}

/** You opened a room that has already closed: which room it was (if this phone remembers), and what's on now there. */
export function RoomAlreadyClosed({ room }: { room: EndedRoom | null }) {
  const navigate = useNavigate();
  const startRoom = useRoomUi((s) => s.startRoom);
  const setNotebook = useUi((s) => s.setNotebook);
  const space = inSpace(room);
  return (
    <div className="mt-5" role="status">
      <p className="nm-label text-[28px]">this room has closed</p>
      <h1 className="m-0 mt-1.5 font-display text-[30px] font-extrabold leading-[1.08] tracking-tight">
        {room?.title ?? 'It’s not open any more'}
      </h1>
      <p className="nm-muted m-0 mt-1.5">
        {space ? `It was in ${space}. Nothing in it was kept.` : 'Nothing in it was kept.'}
      </p>
      <RoomsBlock
        title={space ? `Open now in ${space}` : 'Open now'}
        {...(space && room ? { spaceId: room.spaceId } : {})}
      />
      {/* wide screens have this button in the rooms list on the right */}
      <button
        type="button"
        onClick={() => startRoom(space && room ? room.spaceId : null)}
        className="nm-press mt-3 flex xl:hidden min-h-[52px] w-full items-center justify-center rounded-full border-[1.5px] border-ink bg-paper font-extrabold text-ink shadow-[2px_2px_0_var(--color-shadow)]"
      >
        Open a room
      </button>
      <button
        type="button"
        onClick={() =>
          void navigate(
            space && room ? { to: '/out-there', search: { space: room.spaceId } as never } : { to: '/out-there' },
          )
        }
        className="nm-press mt-6 flex min-h-[52px] w-full items-center justify-center rounded-full border-[1.5px] border-ink bg-teal font-extrabold text-white shadow-[2px_2px_0_var(--color-shadow)]"
      >
        {space ? `Go to ${space}` : 'Back to your spaces'}
      </button>
      <button
        type="button"
        onClick={() => setNotebook(true)}
        className="mt-2 flex min-h-12 w-full items-center justify-center bg-transparent font-extrabold text-ink underline"
      >
        Open your notebook
      </button>
    </div>
  );
}
