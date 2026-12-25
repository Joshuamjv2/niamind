import { useState } from 'react';
import { api, clock, errorCode, type Room } from '@/data/api';
import { useToast } from '@/ui';
import { useRefreshRooms } from './hooks';
import { shareRoom, spaced } from './RoomCode';
import { toWhen, whenMs, WhenPicker } from './WhenPicker';

const big =
  'w-full min-h-[54px] rounded-full border-[1.5px] border-cream bg-teal text-lg font-bold text-white disabled:opacity-60';
const quiet = 'min-h-12 rounded-full border-[1.5px] border-cream bg-transparent px-4 font-bold text-cream';

/** What you can do with a room that hasn't started: say you'll be there or, when it's yours, move it or cancel it. */
export function PlannedRoom({ r, close }: { r: Room; close: () => void }) {
  const say = useToast((s) => s.say);
  const refresh = useRefreshRooms();
  const [busy, setBusy] = useState(false);
  const [doing, setDoing] = useState<'move' | 'cancel' | null>(null);
  const [when, setWhen] = useState(() => toWhen(r.starts ?? Date.now()));
  const at = whenMs(when);

  const act = async (fn: () => Promise<string>) => {
    setBusy(true);
    try {
      say(await fn());
      setDoing(null);
    } catch (e) {
      say(errorCode(e) === 'already_open' ? 'It has just started.' : 'That did not work. Try again.');
    } finally {
      await refresh(r.id);
      setBusy(false);
    }
  };

  if (!r.hosts.some((h) => h.id === 'me'))
    return (
      <button
        type="button"
        className={big}
        disabled={busy}
        onClick={() =>
          void act(async () =>
            (await api.toggleGoing(r.id)) ? 'We’ll remind you 10 minutes before.' : 'Okay, no reminder.',
          )
        }
      >
        {r.going ? 'You’re going. Tap to undo' : 'I’ll be there'}
      </button>
    );

  if (doing === 'move')
    return (
      <>
        <WhenPicker value={when} onChange={setWhen} />
        <button
          type="button"
          className={big}
          disabled={busy || at === null}
          onClick={() =>
            void act(async () => {
              await api.moveRoom(r.id, at!);
              return `Moved to ${clock(at!)}.`;
            })
          }
        >
          {at === null ? 'Move it' : `Move it to ${clock(at)}`}
        </button>
      </>
    );

  if (doing === 'cancel')
    return (
      <button
        type="button"
        className={big.replace('bg-teal', 'bg-rust')}
        disabled={busy}
        onClick={() =>
          void act(async () => {
            await api.cancelRoom(r.id);
            close();
            return 'Cancelled. Everyone who was coming will know.';
          })
        }
      >
        Yes, cancel it
      </button>
    );

  return (
    <>
      {r.code ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="m-0 text-[26px] font-extrabold tabular-nums tracking-[0.12em]">
            <span className="sr-only">The code: </span>
            {spaced(r.code)}
          </p>
          <button
            type="button"
            className={quiet}
            onClick={() =>
              void shareRoom(r)
                .then((how) => how === 'copied' && say('Link copied. It lets people in.'))
                .catch(() => say('Could not share just now.'))
            }
          >
            Share link
          </button>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={`${quiet} flex-1 whitespace-nowrap`}
          onClick={() => {
            setWhen(toWhen(r.starts ?? Date.now()));
            setDoing('move');
          }}
        >
          Change the time
        </button>
        <button type="button" className={`${quiet} flex-1 whitespace-nowrap`} onClick={() => setDoing('cancel')}>
          Cancel the room
        </button>
      </div>
    </>
  );
}
