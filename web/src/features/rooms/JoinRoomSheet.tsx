import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { api, errorCode, qk, type Room } from '@/data/api';
import { Avatar, Lock, Sheet, useToast } from '@/ui';
import { InviteButton } from './InviteButton';
import { useCurrentRoom, useRefreshRooms, useRooms } from './hooks';
import { PlannedRoom } from './PlannedRoom';
import { RoomCode } from './RoomCode';
import { useRoomUi } from './roomStore';
import { howMany } from './howMany';

const big = 'w-full min-h-[54px] rounded-full border-[1.5px] border-cream bg-teal text-lg font-bold text-white';

/** When it starts, and whether it comes round again. */
const starting = (r: Room) => `Starts ${r.startsAt}${r.weekly ? ' · every week' : ''}`;

/** The take-over before you go in: who hosts, who is here, what is on the table. You come in as a listener. */
export function JoinRoomSheet() {
  const { joinId, closeJoin: close } = useRoomUi();
  const navigate = useNavigate();
  const say = useToast((s) => s.say);
  const refresh = useRefreshRooms();
  const { data: rooms = [] } = useRooms();
  const { data: current } = useCurrentRoom();
  const { data: spaces = [] } = useQuery({ queryKey: qk.spaces, queryFn: api.spaces });
  const [busy, setBusy] = useState(false);
  const r = rooms.find((x) => x.id === joinId);
  const other = rooms.find((x) => x.id === current && x.id !== joinId);
  const space =
    r?.spaceId === 'open'
      ? 'Open to everyone'
      : `in ${spaces.find((s) => s.id === r?.spaceId)?.title ?? r?.spaceName ?? 'a space'}`;
  const full = !!r && !r.startsAt && r.here >= r.cap;

  const join = async () => {
    if (!r) return;
    setBusy(true);
    try {
      await api.joinRoom(r.id);
      await refresh(r.id);
      close();
      void navigate({ to: '/rooms/$id', params: { id: r.id } });
    } catch (e) {
      say(errorCode(e) === 'full' ? 'It just filled up. You can join the line.' : 'Could not join right now.');
      await refresh(r.id);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={!!r} onClose={close} title={r ? `Join ${r.title}` : 'Join a room'} hideTitle tone="ink">
      {r ? (
        <div className="flex flex-col gap-4 pb-2">
          <div className="flex min-h-11 items-center justify-between gap-3">
            <p className="nm-label !text-mustard min-w-0 text-[25px]">{space}</p>
            <InviteButton room={r} onInk before={close} />
          </div>
          <h2 className="m-0 font-display text-[40px] font-bold leading-none tracking-tight">{r.title}</h2>
          <p className="m-0 text-[17px] text-cream/85">
            Hosted by {r.hosts.map((h) => (h.id === 'me' ? 'you' : h.name)).join(' and ')}
          </p>
          {r.locked ? (
            <>
              <p className="m-0 flex items-center gap-2 text-[17px] font-bold">
                <Lock size={18} /> Private room · {r.startsAt ? starting(r) : howMany(r.here)}
              </p>
              <RoomCode done={close} />
            </>
          ) : (
            <>
              <div className="flex items-center">
                {(r.startsAt ? r.hosts : r.faces).slice(0, 5).map((f) => (
                  <span key={f.id} className="-mr-2.5">
                    <Avatar a={f.avatar} size={44} />
                  </span>
                ))}
                <span className="ml-6 text-[17px] font-bold">{r.startsAt ? starting(r) : howMany(r.here)}</span>
              </div>
              <div className="rounded-2xl border-[1.5px] border-cream/50 px-4 py-3.5">
                <p className="m-0 font-bold">What it’s about</p>
                <Topic key={r.id} text={r.topic || 'Whatever comes up'} />
              </div>
              {r.startsAt ? null : (
                <p className="m-0 text-[15px] text-cream/80">
                  You’ll come in as a listener. {r.spaceId === 'open' ? 'Nobody' : 'Only the host'} sees you until you
                  choose to speak.
                </p>
              )}
              {other && !r.startsAt && !full ? (
                <p className="m-0 text-sm leading-snug opacity-90">
                  You’ll leave “{other.title}”. You can only be in one room at a time.
                </p>
              ) : null}

              {r.startsAt ? (
                <PlannedRoom key={r.id} r={r} close={close} />
              ) : full ? (
                <>
                  <p className="m-0 rounded-[14px] border-2 border-dashed border-cream/50 px-3.5 py-3 text-[15px] leading-snug">
                    This room is full ({r.cap} people). Join the line and you’ll be let in when someone leaves.
                  </p>
                  <button
                    type="button"
                    className={big}
                    onClick={async () => {
                      const inLine = await api.toggleLine(r.id);
                      await refresh();
                      say(inLine ? 'You’re in the line.' : 'You left the line.');
                    }}
                  >
                    {r.inLine ? 'Leave the line' : 'Join the line'}
                  </button>
                </>
              ) : (
                <button type="button" className={big} disabled={busy} onClick={() => void join()}>
                  Join the room
                </button>
              )}
            </>
          )}
          <button
            type="button"
            onClick={close}
            className="min-h-12 w-full rounded-full border-[1.5px] border-cream bg-transparent font-bold text-cream"
          >
            {r.startsAt && (r.going || r.hosts.some((h) => h.id === 'me')) ? 'Close' : 'Not now'}
          </button>
        </div>
      ) : null}
    </Sheet>
  );
}

/** The start of what it's about; the rest is a tap away when it's long. */
function Topic({ text }: { text: string }) {
  const [all, setAll] = useState(false);
  const long = text.length > 160 || text.split('\n').length > 3;
  return (
    <>
      <p
        className={`m-0 mt-0.5 whitespace-pre-line text-[15px] leading-snug text-cream/85 [overflow-wrap:anywhere] ${long && !all ? 'line-clamp-3' : ''}`}
      >
        {text}
      </p>
      {long ? (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className="min-h-11 bg-transparent p-0 text-[15px] font-bold text-mustard"
        >
          {all ? 'Read less' : 'Read more'}
        </button>
      ) : null}
    </>
  );
}
