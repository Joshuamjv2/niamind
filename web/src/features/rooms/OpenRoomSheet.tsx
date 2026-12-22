import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { api, ROOM_CAP_MAX, ROOM_CAP_MIN, ROOM_LENGTHS } from '@/data/api';
import { Button, Chip, Sheet, useToast } from '@/ui';
import { SpaceChoice, useDefaultSpace, useEnsureJoined } from '@/features/spaces/SpaceChoice';
import { useRefreshRooms } from './hooks';
import { useRoomUi } from './roomStore';
import { lengthLabel } from './roomTime';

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
      <Form initialSpace={openRoomSpace ?? null} />
    </Sheet>
  );
}

function Form({ initialSpace }: { initialSpace: string | null }) {
  const navigate = useNavigate();
  const say = useToast((s) => s.say);
  const refresh = useRefreshRooms();
  const close = useRoomUi((s) => s.closeOpenRoom);
  const { spaces, fallback } = useDefaultSpace(initialSpace);
  const ensureJoined = useEnsureJoined();
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const spaceId = picked ?? fallback;
  const [cap, setCap] = useState(8);
  const [minutes, setMinutes] = useState<(typeof ROOM_LENGTHS)[number]>(60);
  const [approve, setApprove] = useState(false);
  const [busy, setBusy] = useState(false);
  const label = 'nm-muted mb-1.5 mt-4 block text-[13px] font-bold';

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!title.trim() || !spaceId) return;
        setBusy(true);
        try {
          await ensureJoined(spaceId, spaces);
          const id = await api.openRoom({ title, topic, spaceId, cap, minutes, hostApprovesTime: approve });
          await refresh(id);
          close();
          say('Your room is open. You’re the host.');
          void navigate({ to: '/rooms/$id', params: { id } });
        } catch {
          say('Could not open the room. Try again.');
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
        On the table
      </label>
      <input
        id="room-topic"
        className="nm-field"
        placeholder="One thing to talk about"
        value={topic}
        onChange={(e) => setTopic(e.target.value)}
        maxLength={120}
      />
      <div className="mt-4">
        <SpaceChoice value={spaceId} onChange={setPicked} />
      </div>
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
      <p className="nm-muted m-0 mt-1.5 text-[13px]">
        Anyone in the space can come in while there’s a place. When it’s full, people can wait in line.
      </p>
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
      <p className="nm-muted m-0 mt-1.5 text-[13px]">
        {approve
          ? 'Near the end, people inside can ask you for more time.'
          : 'Near the end, anyone inside can add more time if you’re all still talking.'}
      </p>
      <p className="nm-muted m-0 mt-4 text-sm leading-snug">
        A room is live and small. Nothing is kept when it closes, except the notes people take with them.
      </p>
      <Button type="submit" disabled={!title.trim() || busy} className="mt-4 w-full">
        Open the room
      </Button>
    </form>
  );
}
