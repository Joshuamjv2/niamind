import { useNavigate, useRouterState } from '@tanstack/react-router';
import { api } from '@/data/api';
import { useToast } from '@/ui';
import { useCurrentRoom, useRefreshRooms, useRoomView } from './hooks';
import { useRoomUi } from './roomStore';

/** You are still in a room while you look around. Tap to go back; Leave is separate. */
export function RoomBar() {
  const navigate = useNavigate();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const say = useToast((s) => s.say);
  const refresh = useRefreshRooms();
  const { data: current } = useCurrentRoom();
  const { data: view } = useRoomView(current, !!current);
  const seen = useRoomUi((s) => (current ? s.seen[current] : undefined));
  if (!current || !view?.joined || path === `/rooms/${current}`) return null;
  const fresh = view.messages.length > (seen ?? 0);
  return (
    <div
      role="region"
      aria-label="You are in a room"
      className="fixed inset-x-0 bottom-[calc(49.5px+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-[480px] items-center gap-1 border-t-[1.5px] border-ink bg-mustard px-2 md:bottom-6 md:left-auto md:right-6 md:mx-0 md:w-[360px] xl:right-4 xl:w-[300px] md:rounded-full md:border-[1.5px] md:p-1"
    >
      <button
        type="button"
        aria-label="Go back to your room"
        onClick={() => void navigate({ to: '/rooms/$id', params: { id: current } })}
        className="flex min-h-11 min-w-0 flex-1 items-center gap-2 bg-transparent py-0 pl-1.5 pr-2 text-left text-ink"
      >
        <span aria-hidden="true" className="size-2.5 flex-none rounded-full border-[1.5px] border-ink bg-teal" />
        <span className="min-w-0 flex-1 truncate text-[14px] font-bold">
          {view.room.title}{' '}
          <span className="font-semibold">
            ·{' '}
            {view.knocks?.[0]
              ? view.knocks[1]
                ? 'people are knocking'
                : `${view.knocks[0].name} is knocking`
              : `${view.room.here} here${view.speaking ? '' : ' · listening'}`}
          </span>
        </span>
        {fresh ? (
          <span
            role="img"
            aria-label="New messages"
            className="size-2.5 flex-none rounded-full border-[1.5px] border-ink bg-rust"
          />
        ) : null}
      </button>
      <button
        type="button"
        onClick={async () => {
          await api.leaveRoom();
          await refresh(current);
          say('You left the room.');
        }}
        className="min-h-9 flex-none rounded-full border-[1.5px] border-ink bg-paper px-3 text-[13px] font-bold"
      >
        Leave
      </button>
    </div>
  );
}
