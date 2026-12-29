import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { api, clock, ROOM_CAP_MAX, ROOM_CAP_MIN, ROOM_LENGTHS, ROOM_TOPIC_MAX } from '@/data/api';
import { Button, Chip, Sheet, useStillHere, useToast } from '@/ui';
import { JoinFirst } from '@/features/spaces/JoinFirst';
import { SpaceChoice, useDefaultSpace, useEnsureJoined } from '@/features/spaces/SpaceChoice';
import { useRefreshRooms } from './hooks';
import { KnockChips } from './RoomDoor';
import { useRoomUi } from './roomStore';
import { lengthLabel } from './roomTime';
import { soonest, whenMs, WhenPicker, type When } from './WhenPicker';

/** Open a room: a name, one thing on the table, which space, and how many people (4 to 30). You host it. */

const SIZES = [
  { cap: 2, label: 'Two people' },
  { cap: 6, label: 'A few' },
  { cap: 12, label: 'A group' },
];
export function OpenRoomSheet() {
  const { openRoomSpace, closeOpenRoom: close } = useRoomUi();
  return (
    <Sheet open={openRoomSpace !== undefined} onClose={close} title="Open a room" size="tall">
      <JoinFirst close={close}>{(joined) => <Form initialSpace={joined ?? openRoomSpace ?? null} />}</JoinFirst>
    </Sheet>
  );
}

function Form({ initialSpace }: { initialSpace: string | null }) {
  const navigate = useNavigate();
  const say = useToast((s) => s.say);
  const refresh = useRefreshRooms();
  const { closeOpenRoom: close, askJoin } = useRoomUi();
  const still = useStillHere();
  const { spaces, fallback } = useDefaultSpace(initialSpace);
  const ensureJoined = useEnsureJoined();
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const spaceId = picked ?? fallback;
  const [cap, setCap] = useState(8);
  const [minutes, setMinutes] = useState<(typeof ROOM_LENGTHS)[number]>(60);
  const [approve, setApprove] = useState(false);
  const [secret, setSecret] = useState(false);
  const [knock, setKnock] = useState(true);
  const [when, setWhen] = useState<When | null>(null); // null: now
  const [weekly, setWeekly] = useState(false);
  const at = when ? whenMs(when) : null;
  const [busy, setBusy] = useState(false);
  const label = 'nm-muted mb-1.5 mt-4 block text-[13px] font-bold';

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!title.trim() || !spaceId || (when && at === null)) return;
        setBusy(true);
        try {
          await ensureJoined(spaceId, spaces);
          const id = await api.openRoom({
            title,
            topic,
            spaceId,
            cap,
            minutes,
            hostApprovesTime: approve,
            private: secret,
            knock,
            ...(at ? { starts: at, weekly } : {}),
          });
          await refresh(id);
          if (still()) close();
          if (at) {
            say(`Planned for ${clock(at)}${weekly ? ', and every week after' : ''}. We’ll remind you.`);
            if (secret) askJoin(id); // its code, to pass on
            return;
          }
          say(secret ? 'Your room is open. The code is under Host tools.' : 'Your room is open. You’re the host.');
          void navigate({ to: '/rooms/$id', params: { id } });
        } catch {
          say(when ? 'Could not plan the room. Try again.' : 'Could not open the room. Try again.');
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className={label} htmlFor="room-name">
        Room name
      </label>
      <input
        id="room-name"
        className="nm-field"
        placeholder="Slow Sunday check-in"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={60}
      />
      <label className={label} htmlFor="room-topic">
        What it’s about
      </label>
      <textarea
        id="room-topic"
        className="nm-field"
        placeholder="One thing to talk about"
        value={topic}
        onChange={(e) => setTopic(e.target.value)}
        rows={3}
        maxLength={ROOM_TOPIC_MAX}
      />
      <div className="mt-4">
        <SpaceChoice value={spaceId} onChange={setPicked} />
      </div>
      <p className={label} id="room-when">
        When
      </p>
      <div className="mb-3 flex flex-wrap gap-2" role="group" aria-labelledby="room-when">
        <Chip pressed={!when} className="min-h-11 text-[15px]" onClick={() => setWhen(null)}>
          Now
        </Chip>
        <Chip pressed={!!when} className="min-h-11 text-[15px]" onClick={() => setWhen(when ?? soonest())}>
          Later
        </Chip>
      </div>
      {when ? (
        <>
          <WhenPicker value={when} onChange={setWhen} />
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="How often">
            <Chip pressed={!weekly} className="min-h-11 text-[15px]" onClick={() => setWeekly(false)}>
              Just once
            </Chip>
            <Chip pressed={weekly} className="min-h-11 text-[15px]" onClick={() => setWeekly(true)}>
              Every week
            </Chip>
          </div>
        </>
      ) : null}
      <p className={label} id="room-who">
        Who can come in
      </p>
      <div className="flex flex-wrap gap-2" role="group" aria-labelledby="room-who">
        <Chip pressed={!secret} className="min-h-11 text-[15px]" onClick={() => setSecret(false)}>
          The whole space
        </Chip>
        <Chip pressed={secret} className="min-h-11 text-[15px]" onClick={() => setSecret(true)}>
          Private
        </Chip>
      </div>
      <p className={label} id="room-door">
        Coming in
      </p>
      <KnockChips on={knock} onChange={setKnock} labelledBy="room-door" />
      <p className={label}>How big</p>
      <div className="flex flex-wrap gap-2">
        {SIZES.map((s) => (
          <Chip key={s.cap} pressed={cap === s.cap} className="min-h-11 text-[15px]" onClick={() => setCap(s.cap)}>
            {s.label}
          </Chip>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-3">
        <Button
          variant="secondary"
          aria-label="Fewer people"
          disabled={cap <= ROOM_CAP_MIN}
          onClick={() => setCap((c) => c - 1)}
          className="!min-w-12 !px-0 text-[22px]"
        >
          −
        </Button>
        <p className="m-0 flex-1 text-center text-lg font-bold">{`Up to ${cap} people`}</p>
        <Button
          variant="secondary"
          aria-label="More people"
          disabled={cap >= ROOM_CAP_MAX}
          onClick={() => setCap((c) => c + 1)}
          className="!min-w-12 !px-0 text-[22px]"
        >
          +
        </Button>
      </div>
      <p className={label} id="room-length">
        How long
      </p>
      <div className="flex flex-wrap gap-2" role="group" aria-labelledby="room-length">
        {ROOM_LENGTHS.map((m) => (
          <Chip key={m} pressed={minutes === m} className="min-h-11 text-[15px]" onClick={() => setMinutes(m)}>
            {lengthLabel(m)}
          </Chip>
        ))}
      </div>
      <p className={label} id="room-more-time">
        More time
      </p>
      <div className="flex flex-wrap gap-2" role="group" aria-labelledby="room-more-time">
        <Chip pressed={!approve} className="min-h-11 text-[15px]" onClick={() => setApprove(false)}>
          Anyone inside adds it
        </Chip>
        <Chip pressed={approve} className="min-h-11 text-[15px]" onClick={() => setApprove(true)}>
          I say yes first
        </Chip>
      </div>
      <Button
        type="submit"
        disabled={!title.trim() || !spaceId || busy || (!!when && at === null)}
        className="mt-4 w-full"
      >
        {!when ? 'Open the room' : at === null ? 'Plan it' : `Plan it for ${clock(at)}`}
      </Button>
    </form>
  );
}
