import { InviteButton } from './InviteButton';
import { MakePrivate } from './MakePrivate';
import { RoomFromOutside } from './RoomFromOutside';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePersonSheet } from '@/features/people/personSheetStore';
import { useNavigate, useParams, useRouter, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { api, errorCode, qk, type RoomMessage } from '@/data/api';
import { ROOM_CAP_MIN, ROOM_MORE_TIME } from '@/data/api/types';
import { Avatar, Button, DidNotLoad, EmptyPage, Lock, Tabs, useToast, useVisible, Waiting } from '@/ui';
import { useUi } from '@/lib/ui-store';
import { journalRepo } from '@/data/journal/book';
import { needsOpening } from '@/features/journal/lockStore';
import { BackIcon, PenIcon } from '@/app/shell/icons';
import { useRefreshRooms, useRoomView } from './hooks';
import { arrived, forget, sayAgain, sayInRoom, useOutbox, type Outgoing } from './outbox';
import { RoomAbout } from './RoomAbout';
import { codeError, RoomCode, shareRoom, spaced, useComeIn } from './RoomCode';
import { RoomLine } from './RoomLine';
import { useRoomUi } from './roomStore';
import { howMany } from './howMany';
import { useSafety } from '@/features/safety/safetyStore';
import { endsLabel, inLastMinutes, lengthLabel, useNow } from './roomTime';
import { VoiceMessage } from '@/features/voice/VoiceMessage';
import { clock } from '@/features/journal/dates';
import { AtTheDoor, InTheRoom, KnockChips, KnockKnock, canRemove } from './RoomDoor';
import { RoomAlreadyClosed, RoomClosedForYou, recalledRoom, rememberRoom, type EndedRoom } from './RoomEnded';
import { Emojied } from '@/features/emoji/Emojied';
import { EmojiButton, EmojiPanel } from '@/features/emoji/EmojiPanel';
import { useEmojiSheet, useWithCodes } from '@/features/emoji/data';
import { SaveOrSend } from '@/features/emoji/EmojiSheets';
import { InBox } from '@/features/emoji/inBox';
import { madeIn, plainEmojis } from '@/features/emoji/text';

type Tab = 'chat' | 'about' | 'kept' | 'host';

const ghost =
  'min-h-10 rounded-full border-[1.5px] border-ink bg-paper px-3.5 text-sm font-bold text-ink disabled:opacity-50';

const frame =
  'fixed inset-0 z-40 flex flex-col bg-cream md:sticky md:top-0 md:z-auto md:-mb-12 md:-mt-5 md:h-dvh md:border-x-2 md:border-ink';

/**
 * A room. Chat starts from when you came in; pinned lines and shared notes catch you up. The back arrow does not
 * leave: you stay in the room (the yellow bar) while you move around. Leave is its own button.
 */
export function RoomScreen() {
  const openPerson = usePersonSheet((st) => st.open);
  const { id } = useParams({ from: '/_app/rooms/$id' });
  const router = useRouter();
  const navigate = useNavigate();
  const say = useToast((s) => s.say);
  const refresh = useRefreshRooms();
  const { askJoin, markSeen } = useRoomUi();
  const { setNotebook, setNotebookRoom } = useUi();
  const { data: view, isPending, error, refetch } = useRoomView(id);
  const { data: spaces = [] } = useQuery({ queryKey: qk.spaces, queryFn: api.spaces });
  const [tab, setTab] = useState<Tab>('chat');
  const [menu, setMenu] = useState<string | null>(null);
  const openReport = useSafety((st) => st.openReport);
  const [draft, setDraft] = useState('');
  const [speaking, setSpeaking] = useState(false); // a voice note is being made: it has the bar to itself
  const scroller = useRef<HTMLDivElement>(null);
  const toEnd = () => {
    // only the chat moves: scrolling anything into view would move the whole page on a phone
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  };
  // phones: exactly the part of the screen you can see, so the keyboard never covers the message box
  const phone = !window.matchMedia?.('(min-width: 48rem)').matches;
  const seen = useVisible(phone);
  const tight = !!seen && seen.height < 480;
  const room = view?.room;
  // a room ends when someone closes it or its time runs out; then a short countdown everyone sees the same
  const timeUp = !!room?.endsAt && room.endsAt <= Date.now();
  const closing = !!room && (!!room.closing || timeUp);
  const now = useNow(closing ? 1000 : 30_000);
  const closesAt = room?.closesAt ?? (room?.endsAt && timeUp ? room.endsAt + 60_000 : undefined);
  const ended = closing && closesAt !== undefined && now >= closesAt;
  // what we know about this room, kept for when it closes (the room itself is gone by then)
  const here = useRef<{ room: EndedRoom; joined: boolean } | null>(null);
  if (room) {
    const known: EndedRoom = {
      id: room.id,
      title: room.title,
      spaceId: room.spaceId,
      spaceName: room.spaceName || (spaces.find((s) => s.id === room.spaceId)?.title ?? ''),
      hosts: room.hosts.map((h) => h.name),
    };
    here.current = { room: known, joined: !!view?.joined || !!here.current?.joined };
  }
  useEffect(() => {
    if (here.current && view?.joined) rememberRoom(here.current.room);
    // oxlint-disable-next-line react/exhaustive-deps
  }, [room?.id, view?.joined]);
  // you were in it when it closed: once it's gone, this is how we still know to say goodbye properly
  const [stayed, setStayed] = useState(false);
  const leftAtEnd = useRef(false);
  useEffect(() => {
    // at the end, step out quietly so the room bar goes and nothing keeps checking a room that's gone
    if (!ended || leftAtEnd.current) return;
    leftAtEnd.current = true;
    if (here.current?.joined) setStayed(true);
    void api
      .leaveRoom()
      .catch(() => undefined)
      .then(() => refresh(id));
  }, [ended, id, refresh]);
  const count = view?.messages.length ?? 0;
  const codes = useWithCodes();
  const openMade = useEmojiSheet((s) => s.openMade);
  const [emojis, setEmojis] = useState(false);
  const [reactTo, setReactTo] = useState<string | null>(null); // the message you're choosing an emoji for
  const noEmojis = () => {
    setEmojis(false);
    setReactTo(null);
  };
  const box = useRef<HTMLInputElement>(null);
  // what you said that hasn't come back from the server yet
  const all = useOutbox((s) => s.list);
  const outbox = all.filter((o) => o.roomId === id);
  const there = arrived(outbox, view?.messages ?? []);
  const onTheWay = outbox.filter((o) => !there.has(o.key));
  useEffect(() => {
    if (room && view?.joined) setNotebookRoom({ id: room.id, title: room.title, share: view.speaking });
    return () => setNotebookRoom(null);
    // the room is a new object on every check: only what's shown of it counts
    // oxlint-disable-next-line react/exhaustive-deps
  }, [room?.id, room?.title, view?.joined, view?.speaking, setNotebookRoom]);
  useEffect(() => {
    if (view?.joined) markSeen(id, count);
    toEnd();
  }, [id, count, view?.joined, markSeen, tight]);
  useEffect(() => {
    // a message low down: bring all of its buttons up, moving only the chat
    const s = scroller.current;
    const m = menu ? s?.querySelector('[data-menu]') : null;
    if (s && m) s.scrollTop += Math.max(0, m.getBoundingClientRect().bottom + 12 - s.getBoundingClientRect().bottom);
  }, [menu]);
  const saying = onTheWay.length;
  useEffect(() => {
    if (saying) toEnd();
  }, [saying]);

  // came with a link that has the code: straight in. Without it, or if it's an old one, they're asked for it
  const { code, in: inSpace } = useSearch({ from: '/_app/rooms/$id' });
  const comeIn = useComeIn();
  const tried = useRef<string | null>(null);
  useEffect(() => {
    if (!code || code === 'ask' || isPending || tried.current === code) return;
    tried.current = code;
    if (view?.joined) return void navigate({ to: '/rooms/$id', params: { id }, search: {}, replace: true });
    comeIn(code).catch((e: unknown) => {
      say(codeError(e));
      const locked = errorCode(e) === 'wrong_code' || errorCode(e) === 'rate_limited';
      void navigate({ to: '/rooms/$id', params: { id }, search: locked ? { code: 'ask' } : {}, replace: true });
    });
    // oxlint-disable-next-line react/exhaustive-deps
  }, [code, isPending, id]);

  // let in, or the host left: straight in
  const waited = useRef(false);
  useEffect(() => {
    if (!view || view.joined || ended) return void (waited.current = false);
    if (view.door === 'waiting') waited.current = true;
    if (!waited.current || view.keeper || view.door === 'not_now') return;
    waited.current = false;
    api
      .joinRoom(id)
      .catch((e: unknown) => say(codeError(e)))
      .finally(() => void refresh(id));
    // oxlint-disable-next-line react/exhaustive-deps
  }, [view?.door, view?.keeper, view?.joined, ended, id]);

  // from a reminder or a link, before it starts: Home, with the room's own card over it
  const planned = !!room?.startsAt && !room.locked && !view?.joined;
  useEffect(() => {
    if (!planned) return;
    askJoin(id);
    void navigate({ to: '/', replace: true });
    // oxlint-disable-next-line react/exhaustive-deps
  }, [planned, id]);

  const opening = <RoomOnItsWay />;
  const onItsWay = phone ? createPortal(opening, document.body) : opening;
  if (code && code !== 'ask' && !view?.joined) return onItsWay;
  if (isPending || planned) return onItsWay;
  // there until the end: a proper goodbye. Arriving after it closed: which room it was, and what's on now
  if (stayed && here.current) {
    const bye = <RoomClosedForYou room={here.current.room} />;
    return phone ? createPortal(bye, document.body) : bye;
  }
  if (!ended && !view?.joined && (room?.locked || (!room && code === 'ask')))
    return (
      <section aria-label="A private room" className="mx-auto mt-4 max-w-md">
        <p className="m-0 flex items-center gap-2 font-bold text-muted">
          <Lock /> Private room
        </p>
        <h1 className="m-0 mb-4 mt-1 font-display text-[28px] font-bold leading-tight tracking-tight">
          {room?.title ?? 'This room is private'}
        </h1>
        <RoomCode />
      </section>
    );
  const atDoor = errorCode(error) === 'removed' ? 'removed' : view?.joined ? undefined : view?.door;
  if (atDoor && !ended) {
    const door = (
      <AtTheDoor
        id={id}
        title={room?.title ?? recalledRoom(id)?.title ?? 'The room'}
        at={atDoor}
        keeper={view?.keeper}
        frame={frame}
      />
    );
    return phone ? createPortal(door, document.body) : door;
  }
  if (error && view === undefined) return <DidNotLoad error={error} again={refetch} />;
  if (!view || !room || ended)
    return (
      <RoomFromOutside
        id={id}
        ask={!ended && !room}
        inSpace={inSpace}
        closed={<RoomAlreadyClosed room={here.current?.room ?? recalledRoom(id)} />}
      />
    );
  const left = closesAt !== undefined ? Math.max(0, Math.ceil((closesAt - now) / 1000)) : null;

  const spaceName =
    room.spaceId === 'open' ? 'Open to everyone' : (spaces.find((s) => s.id === room.spaceId)?.title ?? '');
  const act = async (fn: () => Promise<unknown>, done?: string) => {
    try {
      await fn();
      await refresh(id);
      if (done) say(done);
    } catch {
      say('That did not work. Try again.');
    }
  };
  const keep = async (m: RoomMessage) => {
    if (needsOpening()) return setMenu(null);
    await journalRepo.add(
      `${plainEmojis(m.text) || 'A voice note'}\n(${m.author.id === 'me' ? 'you' : m.author.name}, in “${room.title}”)`,
      { roomId: room.id, title: room.title },
      undefined,
      m.author.id === 'me' ? m.voice : undefined,
    );
    setMenu(null);
    say('Kept in your notebook. Private to you.');
  };
  const react = (msgId: string, emoji: string, on: boolean) => {
    setMenu(null);
    setReactTo(null);
    api
      .react(msgId, emoji, on)
      .then(() => refresh(id))
      .catch((e: unknown) =>
        say(errorCode(e) === 'enough' ? 'That’s plenty of emojis on this one.' : 'That did not work. Try again.'),
      );
  };
  const leave = () =>
    act(async () => {
      await api.leaveRoom();
      void navigate({ to: '/out-there', search: room.spaceId === 'open' ? {} : { space: room.spaceId } });
    }, 'You left the room.');
  const send = () => {
    const t = draft.trim();
    if (!t) return;
    setDraft('');
    sayInRoom(id, { text: codes(t) }, view.messages, () => refresh(id));
  };
  // Kept holds what lasts while the room is on: pins and shared notes. Host tools is a place, not a person.
  const kept = view.pins.length + view.notes.length;
  // the host chose to approve added time: anyone else only asks
  const asks = !!room.hostApprovesTime && !view.isHost;
  const tabs: [Tab, string][] = [
    ['chat', 'Chat'],
    ['about', 'About'],
    ['kept', `Kept${kept ? ` · ${kept}` : ''}`],
    ...(view.isHost
      ? ([['host', view.pinRequests.length ? `Host tools · ${view.pinRequests.length}` : 'Host tools']] as [
          Tab,
          string,
        ][])
      : []),
  ];

  const screen = (
    <section
      aria-label={room.title}
      className={frame}
      style={phone && seen ? { height: seen.height, top: seen.top, bottom: 'auto' } : undefined}
    >
      <header
        className="flex flex-none items-center gap-1.5 border-b-2 border-ink bg-mint py-1.5 pl-2 pr-3"
        style={{ paddingTop: 'max(6px, env(safe-area-inset-top))' }}
      >
        <button
          type="button"
          aria-label="Back"
          onClick={() => router.history.back()}
          className="grid size-11 flex-none place-items-center bg-transparent"
        >
          <BackIcon />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="m-0 truncate font-display text-[19px] font-bold leading-tight tracking-tight">
            {room.title} {room.private ? <Lock /> : null}
          </h1>
          <p className="m-0 mt-0.5 truncate text-[13px] font-semibold">
            {howMany(room.here)} · {room.spaceName || spaceName}
            {room.endsAt && !closing ? ` · ${endsLabel(room.endsAt, now)}` : ''}
          </p>
        </div>
        <button
          type="button"
          aria-label="Open your notebook"
          onClick={() => setNotebook(true)}
          className="grid size-11 flex-none place-items-center bg-transparent"
        >
          <PenIcon />
        </button>
        {view.joined ? (
          <button type="button" onClick={() => void leave()} className={ghost + ' !min-h-11'}>
            Leave
          </button>
        ) : null}
      </header>

      <div className="flex-none border-b-2 border-dashed border-line bg-paper">
        {view.joined && view.isHost && !tight ? <KnockKnock who={view.knocks ?? []} act={act} /> : null}
        {/* with the keyboard up there's no room for this: the chat and what you're writing come first. About has
            them all round its table */}
        <div className={tight || tab === 'about' ? 'hidden' : 'nm-scroll flex gap-1.5 overflow-x-auto px-3 pt-3'}>
          {view.joined ? <InviteButton room={room} /> : null}
          {room.faces.map((p) => (
            <button
              key={p.id}
              type="button"
              disabled={p.id === 'me'}
              onClick={() => openPerson(p.id, canRemove(room, view.joined && view.isHost, p))}
              className="flex min-h-11 flex-none items-center gap-2 rounded-full bg-transparent py-0 pl-1 pr-2 text-sm font-bold text-ink disabled:opacity-100"
            >
              <Avatar a={p.avatar} size={26} />
              {p.id === 'me' ? 'You' : p.name}
              {room.hosts.some((h) => h.id === p.id) ? (
                <span className="rounded-full border-[1.5px] border-ink bg-mustard px-1.5 text-[11px] font-bold">
                  Host
                </span>
              ) : null}
            </button>
          ))}
        </div>
        <Tabs
          label="Room"
          className={tight ? 'hidden' : 'mx-4'}
          items={tabs.map(([k, label]) => ({ k, label }))}
          value={tab}
          onChange={setTab}
        />
        {view.joined && !closing && view.isHost && view.timeAsk ? (
          <div
            role="region"
            aria-label="Asked for more time"
            className="mx-3 mb-3 rounded-[14px] border-2 border-ink bg-butter px-3.5 py-3"
          >
            <p className="m-0 mb-2 font-bold">
              {view.timeAsk.by ? (view.timeAsk.by.id === 'me' ? 'You' : view.timeAsk.by.name) : 'Someone'} asked for{' '}
              {lengthLabel(view.timeAsk.minutes)} more.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                className="!min-h-11 text-[15px]"
                onClick={() => void act(() => api.answerRoomTime(true), `Added ${lengthLabel(view.timeAsk!.minutes)}.`)}
              >
                Yes
              </Button>
              <Button
                variant="secondary"
                className="!min-h-11 text-[15px]"
                onClick={() => void act(() => api.answerRoomTime(false))}
              >
                Not now
              </Button>
            </div>
          </div>
        ) : view.joined && !closing && inLastMinutes(room.endsAt, now) ? (
          <div
            role="region"
            aria-label="Add time"
            className="mx-3 mb-3 rounded-[14px] border-2 border-ink bg-butter px-3.5 py-3"
          >
            <p className="m-0 font-bold">This room {endsLabel(room.endsAt!, now)}.</p>
            {asks ? (
              <p className="m-0 mb-2 mt-1 text-sm leading-snug">
                {view.timeAsk
                  ? `Asked for ${lengthLabel(view.timeAsk.minutes)} more. Waiting for the host.`
                  : 'Still talking? Ask the host for more time.'}
              </p>
            ) : (
              <p className="m-0 mb-2 mt-1 text-sm leading-snug">Still talking? Anyone here can add time.</p>
            )}
            <div className="flex flex-wrap gap-2">
              {ROOM_MORE_TIME.map((m) => (
                <Button
                  key={m}
                  variant="secondary"
                  className="!min-h-11 text-[15px]"
                  onClick={() =>
                    void act(async () => {
                      const r = await api.moreRoomTime(m);
                      say(r.asked ? 'Asked the host.' : `Added ${lengthLabel(m)}.`);
                    })
                  }
                >
                  + {lengthLabel(m)}
                </Button>
              ))}
            </div>
          </div>
        ) : null}
        {closing ? (
          <div
            className="mx-3 mb-3 rounded-[14px] border-2 border-dashed border-ink bg-butter px-3.5 py-3"
            role="status"
          >
            <p className="m-0 font-bold">
              {left !== null ? (
                <>
                  This room closes in{' '}
                  <span className="tabular-nums">
                    {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
                  </span>
                  .
                </>
              ) : (
                'This room is closing soon.'
              )}
            </p>
            <p className="m-0 mb-2 mt-1 text-sm leading-snug">
              Nothing is kept. Leave a note first, and keep any pinned line you want.
            </p>
            <Button onClick={() => setNotebook(true)} className="!min-h-11 text-[15px]">
              Open your notebook
            </Button>
          </div>
        ) : null}
      </div>

      <div ref={scroller} className="nm-scroll min-h-0 flex-1 overflow-y-auto p-4">
        {!view.joined ? (
          <div className="rounded-2xl border-2 border-dashed border-ink p-4">
            <p className="m-0 font-bold">You’re not in this room.</p>
            <p className="nm-muted mb-3 mt-1 text-sm">You can read what’s pinned. Join to listen in.</p>
            <Button onClick={() => askJoin(room.id)}>Join the room</Button>
          </div>
        ) : null}

        {tab === 'chat' && view.joined ? (
          <div className="flex flex-col gap-3">
            {view.messages.length === 0 && !onTheWay.length ? (
              <EmptyPage art="table" line="It starts from here" />
            ) : null}
            {view.messages.map((m) => {
              const mine = m.author.id === 'me';
              return (
                <RoomLine
                  key={m.id}
                  m={m}
                  open={menu === m.id}
                  onOpen={() => setMenu(menu === m.id ? null : m.id)}
                  canReact={view.speaking && !ended}
                  onReact={(e, on) => react(m.id, e, on)}
                  onMore={() => {
                    setMenu(null);
                    setEmojis(false);
                    setReactTo(m.id);
                  }}
                >
                  {madeIn(m.text).map((e) => (
                    <button
                      key={e.code}
                      type="button"
                      className={ghost}
                      onClick={() => {
                        setMenu(null);
                        openMade(e.code);
                      }}
                    >
                      <SaveOrSend code={e.code} name={e.name} />
                    </button>
                  ))}
                  <button type="button" className={ghost} onClick={() => void keep(m)}>
                    Keep in my notebook
                  </button>
                  {view.isHost ? (
                    <button
                      type="button"
                      className={ghost}
                      onClick={() => {
                        setMenu(null);
                        void act(
                          () => api.setPinned(m.id, !m.pinned),
                          m.pinned ? 'Unpinned.' : 'Pinned for everyone, and for anyone who comes in late.',
                        );
                      }}
                    >
                      {m.pinned ? 'Unpin' : 'Pin'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={ghost}
                      disabled={m.pinned || m.suggested}
                      onClick={() => {
                        setMenu(null);
                        void act(() => api.suggestPin(m.id), 'Suggested to the host.');
                      }}
                    >
                      {m.pinned ? 'Pinned' : m.suggested ? 'Suggested' : 'Suggest pin'}
                    </button>
                  )}
                  {!mine ? (
                    <button
                      type="button"
                      className={ghost}
                      onClick={() => {
                        setMenu(null);
                        openReport({
                          kind: 'message',
                          id: m.id,
                          about: { id: m.author.id, name: m.author.name },
                        });
                      }}
                    >
                      Report
                    </button>
                  ) : null}
                </RoomLine>
              );
            })}
            {onTheWay.map((o) => (
              <OnItsWay key={o.key} o={o} again={() => sayAgain(o, () => refresh(id))} />
            ))}
          </div>
        ) : null}

        {tab === 'about' ? (
          <RoomAbout
            room={room}
            spaceName={room.spaceName || spaceName}
            colour={spaces.find((s) => s.id === room.spaceId)?.colour}
            isHost={view.isHost}
            now={now}
          />
        ) : null}

        {tab === 'kept' ? (
          <div>
            <h3 className="nm-heading mb-2">Pinned</h3>
            <p className="nm-muted mb-2.5 mt-0 text-sm leading-snug">
              The only chat that catches people up. Hosts choose what to pin. Pins go when the room closes.
            </p>
            {view.pins.length === 0 ? (
              <p className="nm-muted rounded-[14px] border-2 border-dashed border-ink px-3.5 py-3 text-[15px]">
                Nothing pinned yet.
              </p>
            ) : null}
            {view.pins.map((p) => (
              <div
                key={p.id}
                className="mb-2.5 rounded-2xl border-[1.5px] border-ink bg-paper px-3.5 py-3 shadow-[2px_2px_0_var(--color-shadow)]"
              >
                <div className="flex items-center gap-2">
                  <Avatar a={p.author.avatar} size={24} />
                  <span className="text-sm font-bold">{p.author.id === 'me' ? 'You' : p.author.name}</span>
                </div>
                <p className="m-0 mb-1 mt-1.5 text-[17px] leading-normal">
                  <Emojied text={p.text} />
                </p>
                <div className="flex gap-3.5">
                  <button
                    type="button"
                    onClick={() => void keep(p)}
                    className="min-h-11 bg-transparent p-0 text-[15px] font-bold text-link"
                  >
                    Keep in my notebook
                  </button>
                  {view.isHost ? (
                    <button
                      type="button"
                      onClick={() => void act(() => api.setPinned(p.id, false), 'Unpinned.')}
                      className="min-h-11 bg-transparent p-0 text-[15px] font-bold text-muted"
                    >
                      Unpin
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
            <h3 className="nm-heading mb-2 mt-7">Notes shared here</h3>
            <p className="nm-muted mb-2.5 mt-0 text-sm leading-snug">
              Writing people chose to share in this room. When it closes, everyone keeps only their own copy.
            </p>
            {view.notes.length === 0 ? (
              <p className="nm-muted rounded-[14px] border-2 border-dashed border-ink px-3.5 py-3 text-[15px]">
                Nobody has shared a note yet.
              </p>
            ) : null}
            {view.notes.map((n) => (
              <div key={n.id} className="mb-2.5 rounded-2xl border-[1.5px] border-ink bg-butter px-3.5 py-3">
                <div className="flex items-center gap-2">
                  <Avatar a={n.author.avatar} size={24} />
                  <span className="text-sm font-bold">{n.author.id === 'me' ? 'You' : n.author.name}</span>
                </div>
                <p className="m-0 mt-1.5 whitespace-pre-wrap text-[17px] leading-normal">
                  <Emojied text={n.text} />
                </p>
              </div>
            ))}
            {view.speaking ? (
              <Button className="mt-1.5 w-full" onClick={() => setNotebook(true)}>
                Write a note
              </Button>
            ) : null}
          </div>
        ) : null}

        {tab === 'host' && view.isHost ? (
          <div>
            <InTheRoom view={view} />
            {room.code ? (
              <div className="mb-5">
                <h3 className="nm-heading mb-1">The code</h3>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="m-0 mr-2 text-[26px] font-extrabold tabular-nums tracking-[0.12em]">
                    {spaced(room.code)}
                  </p>
                  <button
                    type="button"
                    className={ghost + ' !min-h-11'}
                    onClick={() =>
                      void shareRoom(room)
                        .then((how) => how === 'copied' && say('Link copied. They’ll need the code too.'))
                        .catch(() => say('Could not share just now.'))
                    }
                  >
                    Share link
                  </button>
                  <button
                    type="button"
                    className={ghost + ' !min-h-11'}
                    onClick={() => void act(() => api.newRoomCode(), 'New code. The old one has stopped working.')}
                  >
                    New code
                  </button>
                </div>
              </div>
            ) : null}
            {room.private || room.spaceId === 'open' ? null : <MakePrivate id={id} />}
            {room.spaceId === 'open' ? null : (
              <div className="mb-6">
                <h3 id="room-door" className="nm-heading mb-2">
                  Coming in
                </h3>
                <KnockChips
                  on={room.knock ?? true}
                  onChange={(on) => void act(() => api.setRoomKnock(on))}
                  labelledBy="room-door"
                />
              </div>
            )}
            <h3 className="nm-heading mb-2">Pin suggestions</h3>
            {view.pinRequests.length === 0 ? (
              <p className="nm-muted mb-2.5 mt-0 text-[15px] leading-snug">
                None right now. Anyone in the room can suggest a message. You can also pin any line yourself.
              </p>
            ) : null}
            {view.pinRequests.map((r) => (
              <div key={r.id} className="mb-2.5 rounded-2xl border-[1.5px] border-ink bg-paper px-3.5 py-3">
                <p className="nm-muted m-0 text-[13px] font-bold">Suggested for pinning</p>
                <p className="m-0 mb-2 mt-1 text-base leading-snug">
                  <Emojied text={r.text} />
                </p>
                <div className="flex gap-2.5">
                  <Button
                    className="!min-h-11 text-[15px]"
                    onClick={() => void act(() => api.setPinned(r.id, true), 'Pinned.')}
                  >
                    Pin
                  </Button>
                  <Button
                    variant="secondary"
                    className="!min-h-11 text-[15px]"
                    onClick={() => void act(() => api.dismissPin(r.id))}
                  >
                    Not this one
                  </Button>
                </div>
              </div>
            ))}
            <h3 className="nm-heading mb-2 mt-6">Room size</h3>
            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-label="Fewer people"
                disabled={room.cap <= Math.max(ROOM_CAP_MIN, room.here)}
                onClick={() => void act(() => api.setRoomCap(room.cap - 1))}
                className={ghost + ' !min-h-12 w-12 !px-0 text-[22px]'}
              >
                −
              </button>
              <p className="m-0 flex-1 text-center font-bold">Up to {room.cap} people</p>
              <button
                type="button"
                aria-label="More people"
                disabled={room.cap >= 30}
                onClick={() => void act(() => api.setRoomCap(room.cap + 1))}
                className={ghost + ' !min-h-12 w-12 !px-0 text-[22px]'}
              >
                +
              </button>
            </div>
            <h3 className="nm-heading mb-2 mt-6">Closing</h3>
            <p className="nm-muted mb-2.5 mt-0 text-sm leading-snug">
              Everyone gets a heads-up first. Then the room and its chat are gone. Nothing is kept.
            </p>
            <Button
              variant="secondary"
              className="w-full"
              disabled={closing}
              onClick={() => void act(() => api.closeRoom(), 'Everyone has been told the room is closing.')}
            >
              {closing ? 'Closing soon' : 'Close the room'}
            </Button>
          </div>
        ) : null}
      </div>

      {(emojis || reactTo) && view.joined && view.speaking && tab === 'chat' ? (
        <EmojiPanel
          into={() => box.current}
          pick={reactTo ? (e) => react(reactTo, e, true) : undefined}
          onClose={noEmojis}
          className="min-h-[150px] flex-[0_1_330px] border-t-2 border-ink bg-cream px-3 pt-2.5"
        />
      ) : null}
      {view.joined && tab === 'chat' ? (
        view.speaking ? (
          <form
            className="flex flex-none items-center gap-2.5 border-t-2 border-ink bg-paper px-3 pt-2"
            style={{ paddingBottom: 'max(8px, env(safe-area-inset-bottom))' }}
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <VoiceMessage
              onActive={(on) => {
                setSpeaking(on);
                if (on) noEmojis();
              }}
              // shown in the chat at once; the recorder is free for the next one
              onSend={(blob, secs) => sayInRoom(id, { voice: { blob, secs } }, view.messages, () => refresh(id))}
            />
            {speaking ? null : (
              <>
                <EmojiButton
                  open={emojis || !!reactTo}
                  onClick={() => {
                    setEmojis(!emojis && !reactTo);
                    setReactTo(null);
                  }}
                  className="-mx-1.5"
                />
                <input
                  ref={box}
                  className="nm-field min-w-0 flex-1 !rounded-full !px-4"
                  aria-label="Write a message"
                  placeholder="Say something"
                  onPointerDown={phone ? noEmojis : undefined} // the keyboard takes their place
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                />
                <InBox box={() => box.current} text={draft} />
                <Button type="submit" aria-label="Send" disabled={!draft.trim()} className="!min-w-12 !px-0">
                  →
                </Button>
              </>
            )}
          </form>
        ) : (
          <div className="flex-none border-t-2 border-ink bg-paper px-4 pb-6 pt-3.5">
            <p className="nm-muted m-0 mb-2.5 text-center text-sm">
              You’re listening in. {room.spaceId === 'open' ? 'Nobody' : 'Only the host'} can see you until you speak.
            </p>
            <Button className="w-full" onClick={() => void act(() => api.speak())}>
              Join the conversation
            </Button>
          </div>
        )
      ) : null}
    </section>
  );
  // phones: on top of everything. Inside the page, an iPhone can put it under the tab bar, which then covers the
  // message box and "Join the conversation"
  return phone ? createPortal(screen, document.body) : screen;
}

/** The room's own frame while it opens, so nothing jumps when it's there. */
const RoomOnItsWay = () => (
  <div className={frame}>
    <div
      className="flex-none border-b-2 border-ink bg-mint pb-1.5"
      style={{ paddingTop: 'max(6px, env(safe-area-inset-top))' }}
    >
      <div className="h-11" />
    </div>
    <Waiting as="chat" className="p-4" />
  </div>
);

/** Your own line while it is on its way, or if it didn't get there. */
function OnItsWay({ o, again }: { o: Outgoing; again: () => void }) {
  const failed = o.state === 'failed';
  return (
    <div className="flex items-end justify-end gap-2.5">
      <div className="max-w-[80%]">
        <p
          className={[
            'm-0 rounded-[16px_16px_4px_16px] border-[1.5px] border-dashed border-ink bg-mustard px-3.5 py-2 text-base leading-snug text-ink [overflow-wrap:anywhere]',
            failed ? '' : 'opacity-60',
          ].join(' ')}
        >
          {o.voice ? `Voice note · ${clock(o.voice.secs)}` : <Emojied text={o.text} still />}
        </p>
        {failed ? (
          <div className="flex items-center justify-end gap-3 text-sm font-bold" role="alert">
            <span className="text-rust-deep">Not sent</span>
            <button type="button" onClick={again} className="min-h-11 bg-transparent p-0 font-bold underline">
              Try again
            </button>
            <button
              type="button"
              onClick={() => forget(o.key)}
              className="min-h-11 bg-transparent p-0 font-bold underline"
            >
              Remove
            </button>
          </div>
        ) : (
          <p className="m-0 mx-1 mt-0.5 text-right text-xs font-bold text-muted">Sending…</p>
        )}
      </div>
    </div>
  );
}
