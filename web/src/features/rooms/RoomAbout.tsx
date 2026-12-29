import { canRemove } from './RoomDoor';
import { useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { api, clock, ROOM_TOPIC_MAX, type Room } from '@/data/api';
import { describeError } from '@/features/auth/messages';
import { useCreate } from '@/features/create/createStore';
import { usePersonSheet } from '@/features/people/personSheetStore';
import { Avatar, Button, Lock, Sheet, useToast } from '@/ui';
import { textOn } from '@/ui/contrast';
import { useRefreshRooms } from './hooks';
import { endsLabel } from './roomTime';

const PORCH = '#FFF1C7';

/** About a room: a card with what it's about, everyone who's talking round one table, and how long is left. */
export function RoomAbout({
  room,
  spaceName,
  colour = PORCH,
  isHost,
  now,
}: {
  room: Room;
  spaceName: string;
  colour?: string | undefined;
  isHost: boolean;
  now: number;
}) {
  const [editing, setEditing] = useState(false);
  const on = textOn(colour);
  const porch = room.spaceId === 'open';
  const canEdit = isHost && !porch && !room.closing;
  const total = room.openedAt && room.endsAt ? room.endsAt - room.openedAt : 0;
  const gone = total > 0 ? Math.min(100, Math.max(2, ((now - room.openedAt!) / total) * 100)) : 0;
  return (
    <div className="mx-auto max-w-[520px] pb-4">
      <article
        className="relative mt-3 -rotate-1 rounded-[22px] border-[1.5px] border-ink px-5 pb-5 pt-6 shadow-[4px_4px_0_var(--color-shadow)]"
        style={{ background: colour, color: on.ink }}
      >
        <span
          aria-hidden="true"
          className="absolute -top-3 left-1/2 h-6 w-24 -translate-x-1/2 rotate-2 border-x border-dashed border-ink/30 bg-mustard/80"
        />
        <p className="m-0 font-hand text-[24px] leading-none" style={{ color: on.muted }}>
          on the table
        </p>
        <h2 className="m-0 mt-1.5 font-display text-[31px] font-extrabold leading-[1.05] tracking-tight [overflow-wrap:anywhere]">
          {room.title} {room.private ? <Lock size={20} /> : null}
        </h2>
        {room.topic ? (
          <p className="m-0 mt-3 whitespace-pre-line text-[17px] leading-relaxed [overflow-wrap:anywhere]">
            {room.topic}
          </p>
        ) : null}
        {canEdit ? (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="nm-press mt-4 min-h-11 rounded-full border-[1.5px] border-[#1B2240] bg-[#FFFDF8] px-4 text-[15px] font-bold text-[#1B2240]"
          >
            {room.topic ? 'Edit' : 'Say what it’s about'}
          </button>
        ) : null}
      </article>

      <Table room={room} isHost={isHost} />

      {room.endsAt && !room.closing ? (
        <div className="mt-6">
          <div className="h-3.5 overflow-hidden rounded-full border-[1.5px] border-ink bg-paper" aria-hidden="true">
            <span className="block h-full border-r-[1.5px] border-ink bg-teal" style={{ width: `${gone}%` }} />
          </div>
          <p className="m-0 mt-2 flex justify-between gap-3 text-[15px] font-bold">
            <span className="text-muted">{room.openedAt ? `Opened ${clock(room.openedAt)}` : ''}</span>
            <span>{endsLabel(room.endsAt, now)}</span>
          </p>
        </div>
      ) : null}
      {porch ? null : (
        <Link
          to="/out-there"
          search={{ space: room.spaceId } as never}
          className="nm-press mt-5 flex min-h-14 items-center gap-3 rounded-[18px] border-[1.5px] border-ink bg-paper px-3.5 font-bold text-ink no-underline shadow-[2px_2px_0_var(--color-shadow)]"
        >
          <span
            aria-hidden="true"
            className="size-6 flex-none rounded-lg border-[1.5px] border-ink"
            style={{ background: colour }}
          />
          <span className="min-w-0 flex-1 truncate">{spaceName}</span>
          <span aria-hidden="true">→</span>
        </Link>
      )}
      <Sheet open={editing} onClose={() => setEditing(false)} title="What it’s about">
        {editing ? <Edit room={room} done={() => setEditing(false)} /> : null}
      </Sheet>
    </div>
  );
}

/** As many as sit round it comfortably on a phone; with more, the last chair says how many and opens the whole list. */
const CHAIRS = 6;

/** Those talking sit round it, the host at the head; an empty chair invites someone. Listeners are only a line. */
function Table({ room, isHost }: { room: Room; isHost: boolean }) {
  const openPerson = usePersonSheet((s) => s.open);
  const inviteTo = useCreate((s) => s.inviteTo);
  const hosts = room.hosts.map((h) => h.id);
  const people = [...room.faces].sort((a, b) => Number(hosts.includes(b.id)) - Number(hosts.includes(a.id)));
  const canInvite = !room.closing && !(room.private && !room.code);
  const [list, setList] = useState(false);
  const sitting = people.length > CHAIRS ? people.slice(0, CHAIRS - 1) : people;
  const more = people.length - sitting.length;
  const taken = sitting.length + (more ? 1 : 0);
  const seats = taken + (canInvite ? 1 : 0);
  const listening = Math.max(0, room.here - people.length);
  // two people sit across from each other, with the empty chair between them; more go round from the head, evenly
  const few = sitting.length <= 2;
  const seat = (i: number) => {
    const a = few ? [Math.PI, 0, Math.PI / 2][i]! : (i / Math.max(seats, 1)) * 2 * Math.PI - Math.PI / 2;
    return { left: `${50 + 39 * Math.cos(a)}%`, top: `${50 + 39 * Math.sin(a)}%` };
  };
  const place =
    'absolute flex w-[76px] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1 bg-transparent p-0';
  return (
    <section
      aria-label="At the table"
      className={`relative mx-auto mt-5 w-full max-w-[380px] ${few ? 'h-[240px]' : 'h-[300px]'}`}
    >
      <div className="absolute inset-x-[21%] inset-y-[23%] flex flex-col items-center justify-center rounded-[50%] border-[1.5px] border-ink bg-sand shadow-[3px_4px_0_var(--color-shadow)]">
        <svg
          aria-hidden="true"
          viewBox="0 0 90 44"
          width="90"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M14 20h20v10a7 7 0 0 1-7 7h-6a7 7 0 0 1-7-7zM34 23h3a4 4 0 0 1 0 8h-3" fill="var(--color-mint)" />
          <path d="M20 14c-2-3 2-4 0-7M28 14c-2-3 2-4 0-7" />
          <path d="M52 19l22-4 4 18-22 4z" fill="var(--color-paper)" />
          <path d="M57 24l12-2M58 29l9-1.6" />
        </svg>
        {listening ? <span className="mt-1 font-hand text-[21px] leading-none">{listening} listening</span> : null}
      </div>
      <ul className="m-0 list-none p-0">
        {sitting.map((p, i) => (
          <li key={p.id} className="contents">
            <button
              type="button"
              disabled={p.id === 'me'}
              onClick={() => openPerson(p.id, canRemove(room, isHost, p))}
              className={place}
              style={seat(i)}
            >
              <span className="relative">
                <Avatar a={p.avatar} size={52} />
                {hosts.includes(p.id) ? (
                  <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border-[1.5px] border-ink bg-mustard px-1.5 text-[11px] font-bold leading-[15px] text-ink">
                    Host
                  </span>
                ) : null}
              </span>
              <span className="mt-0.5 max-w-full truncate text-[14px] font-bold leading-tight text-ink">
                {p.id === 'me' ? 'You' : p.name}
              </span>
            </button>
          </li>
        ))}
        {more ? (
          <li className="contents">
            <button type="button" onClick={() => setList(true)} className={place} style={seat(sitting.length)}>
              <span className="grid size-[52px] place-items-center rounded-full border-[1.5px] border-ink bg-lavender font-display text-[18px] font-bold text-ink">
                +{more}
              </span>
              <span className="mt-0.5 text-[14px] font-bold leading-tight text-ink">See all</span>
            </button>
          </li>
        ) : null}
        {canInvite ? (
          <li className="contents">
            <button type="button" onClick={() => inviteTo(room)} className={place} style={seat(taken)}>
              <span
                aria-hidden="true"
                className="grid size-[52px] place-items-center rounded-full border-2 border-dashed border-ink bg-cream font-display text-[24px] font-bold text-ink"
              >
                +
              </span>
              <span className="mt-0.5 text-[14px] font-bold leading-tight text-ink">Invite</span>
            </button>
          </li>
        ) : null}
      </ul>
      <Sheet open={list} onClose={() => setList(false)} title="At the table" size="tall">
        <ul className="m-0 list-none p-0">
          {people.map((p) => (
            <li key={p.id} className="border-t border-dashed border-line first:border-t-0">
              <button
                type="button"
                disabled={p.id === 'me'}
                onClick={() => {
                  setList(false);
                  openPerson(p.id, canRemove(room, isHost, p));
                }}
                className="flex min-h-14 w-full items-center gap-3 bg-transparent py-1.5 text-left font-bold text-ink disabled:opacity-100"
              >
                <Avatar a={p.avatar} size={40} />
                <span className="min-w-0 flex-1 truncate">{p.id === 'me' ? 'You' : p.name}</span>
                {hosts.includes(p.id) ? (
                  <span className="rounded-full border-[1.5px] border-ink bg-mustard px-2 text-[12px]">Host</span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
    </section>
  );
}

function Edit({ room, done }: { room: Room; done: () => void }) {
  const refresh = useRefreshRooms();
  const say = useToast((s) => s.say);
  const [title, setTitle] = useState(room.title);
  const [topic, setTopic] = useState(room.topic);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.setRoomAbout({ title: title.trim(), topic: topic.trim() });
      await refresh(room.id);
      done();
      say('Saved.');
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={(e) => void save(e)}>
      <label className="nm-muted mb-1.5 block text-[13px] font-bold" htmlFor="about-title">
        Room name
      </label>
      <input
        id="about-title"
        className="nm-field"
        maxLength={60}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <label className="nm-muted mb-1.5 mt-4 block text-[13px] font-bold" htmlFor="about-topic">
        What it’s about
      </label>
      <textarea
        id="about-topic"
        className="nm-field"
        rows={6}
        maxLength={ROOM_TOPIC_MAX}
        value={topic}
        onChange={(e) => setTopic(e.target.value)}
      />
      {error ? (
        <p role="alert" className="m-0 mt-2 font-bold text-rust-deep">
          {error}
        </p>
      ) : null}
      <Button type="submit" className="mt-4 w-full" disabled={!title.trim() || busy}>
        Save
      </Button>
    </form>
  );
}
