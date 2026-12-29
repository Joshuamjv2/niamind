import { useState } from 'react';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { BackIcon } from '@/app/shell/icons';
import { api, type Person, type Room, type RoomView } from '@/data/api';
import { usePersonSheet } from '@/features/people/personSheetStore';
import { Avatar, Button, Chip, EmptyPage, useToast } from '@/ui';
import { useRefreshRooms } from './hooks';

/** You're at the door: waiting for a host, told not now, or removed by one. The whole screen, like the room. */
export function AtTheDoor({
  id,
  title,
  at,
  keeper,
  frame,
}: {
  id: string;
  title: string;
  at: 'waiting' | 'not_now' | 'removed';
  keeper?: string | undefined;
  frame: string;
}) {
  const router = useRouter();
  const navigate = useNavigate();
  const refresh = useRefreshRooms();
  const waiting = at === 'waiting';
  const away = () => void navigate({ to: '/out-there', search: {}, replace: true });
  const stop = async () => {
    await api.stopWaiting(id).catch(() => undefined); // they stop counting as here soon anyway
    away();
    void refresh(id);
  };
  return (
    <section aria-label={title} className={frame}>
      <header
        className="flex flex-none items-center gap-1.5 border-b-2 border-ink bg-mint py-1.5 pl-2 pr-3"
        style={{ paddingTop: 'max(6px, env(safe-area-inset-top))' }}
      >
        <button
          type="button"
          aria-label="Back"
          onClick={() => (waiting ? void stop() : router.history.back())}
          className="grid size-11 flex-none place-items-center bg-transparent"
        >
          <BackIcon />
        </button>
        <h1 className="m-0 min-w-0 flex-1 truncate font-display text-[19px] font-bold leading-tight tracking-tight">
          {title}
        </h1>
      </header>
      <div role="status" className="grid min-h-0 flex-1 place-items-center overflow-y-auto p-4">
        <EmptyPage
          art="door"
          line={waiting ? 'You knocked' : at === 'not_now' ? 'Not right now' : 'The host removed you from this room'}
        >
          <div>
            {at === 'not_now' ? null : (
              <p className="m-0 mb-4 text-[17px] font-bold">
                {waiting ? `Waiting for ${keeper ?? 'the host'} to let you in` : 'You can’t come back in.'}
              </p>
            )}
            {waiting ? (
              <Button variant="secondary" onClick={() => void stop()}>
                Stop waiting
              </Button>
            ) : (
              <Button onClick={away}>Find another room</Button>
            )}
          </div>
        </EmptyPage>
      </div>
    </section>
  );
}

/** The host's choice: people knock and are let in, or come straight in. */
export const KnockChips = ({
  on,
  onChange,
  labelledBy,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  labelledBy: string;
}) => (
  <div className="flex flex-wrap gap-2" role="group" aria-labelledby={labelledBy}>
    <Chip pressed={on} className="min-h-11 text-[15px]" onClick={() => onChange(true)}>
      I let people in
    </Chip>
    <Chip pressed={!on} className="min-h-11 text-[15px]" onClick={() => onChange(false)}>
      Straight in
    </Chip>
  </div>
);

/** For its hosts: who's at the door. */
export function KnockKnock({ who, act }: { who: Person[]; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  if (!who.length) return null;
  const answer = async (id: string | null, yes: boolean) => {
    setBusy(true);
    await act(() => api.answerDoor(id, yes));
    setBusy(false);
  };
  return (
    <div
      role="region"
      aria-label="At the door"
      className="mx-3 mt-3 rounded-[18px] border-[1.5px] border-ink bg-butter px-3 py-2 shadow-[2px_2px_0_var(--color-shadow)]"
    >
      <div className="flex min-h-9 items-center justify-between gap-3">
        <p role="status" className="m-0 font-hand text-[24px] font-semibold leading-none">
          knock knock
        </p>
        {who.length > 1 ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void answer(null, true)}
            className="min-h-11 bg-transparent p-0 text-[15px] font-bold text-link"
          >
            Let everyone in
          </button>
        ) : null}
      </div>
      <ul className="nm-scroll my-0 -mr-1 ml-0 max-h-[164px] list-none overflow-y-auto p-0 pr-1">
        {who.map((p) => (
          <li key={p.id} className="flex items-center gap-2 py-1">
            <Avatar a={p.avatar} size={36} />
            <span className="min-w-0 flex-1 truncate font-bold">{p.name}</span>
            <Button
              variant="secondary"
              aria-label={`Not now, ${p.name}`}
              disabled={busy}
              className="!min-h-11 flex-none !px-3.5 text-[15px]"
              onClick={() => void answer(p.id, false)}
            >
              Not now
            </Button>
            <Button
              aria-label={`Let ${p.name} in`}
              disabled={busy}
              className="!min-h-11 flex-none !px-3.5 text-[15px]"
              onClick={() => void answer(p.id, true)}
            >
              Let in
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** For its hosts: everyone in it, the ones only listening too. A name opens their card. */
export function InTheRoom({ view }: { view: RoomView }) {
  const openPerson = usePersonSheet((s) => s.open);
  const listening = view.listeners ?? [];
  const all = [...view.room.faces, ...listening].filter((p) => p.id !== 'me');
  if (!all.length) return null;
  return (
    <div className="mb-6">
      <h3 className="nm-heading mb-1">In the room</h3>
      <ul className="m-0 list-none p-0">
        {all.map((p) => (
          <li key={p.id} className="border-t border-dashed border-line first:border-t-0">
            <button
              type="button"
              onClick={() => openPerson(p.id, canRemove(view.room, view.isHost, p))}
              className="flex min-h-14 w-full items-center gap-3 bg-transparent py-1.5 text-left text-ink"
            >
              <Avatar a={p.avatar} size={36} />
              <span className="min-w-0 flex-1 truncate font-bold">{p.name}</span>
              {listening.includes(p) ? <span className="text-[14px] text-muted">listening</span> : null}
              <span aria-hidden="true" className="text-xl text-muted">
                ›
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What a person's card needs so a host can remove them from it. Not another host, and nobody on the porch. */
export const canRemove = (room: Room, host: boolean, p: Person) =>
  host && room.spaceId !== 'open' && !room.hosts.some((h) => h.id === p.id)
    ? { roomId: room.id, name: p.name }
    : undefined;

/** On their card: out of the room, for good. */
export function RemoveFromRoom({
  id,
  from,
  onCancel,
  done,
}: {
  id: string;
  from: { roomId: string; name: string };
  onCancel: () => void;
  done: () => void;
}) {
  const say = useToast((s) => s.say);
  const refresh = useRefreshRooms();
  const [busy, setBusy] = useState(false);
  return (
    <div>
      <p className="m-0 text-base leading-snug">
        They leave straight away and can never come back into this room. This can’t be undone.
      </p>
      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          disabled={busy}
          className="!bg-rust-deep"
          onClick={async () => {
            setBusy(true);
            try {
              await api.removeFromRoom(id);
              await refresh(from.roomId);
              done();
              say(`${from.name} was removed.`);
            } catch {
              say('That did not work. Try again.');
              setBusy(false);
            }
          }}
        >
          Remove
        </Button>
      </div>
    </div>
  );
}
