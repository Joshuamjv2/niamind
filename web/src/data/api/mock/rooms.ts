import { clock } from '../clock';
/** Rooms: joining, chat, pins, hosting and time, on the pretend server. */
import type { OpenRoomInput, Reaction, Room, RoomView, VoiceRef } from '../types';
import { db, mockTiming, startChatter, wait, person, roomOut, msgOut, inRoom, roomMsg, leave } from './state';

export const roomsMock = {
  sendRoomVoice: async (blob: Blob, secs: number) => {
    const { journalTransport } = await import('@/features/voice/transport');
    return roomsMock.sendRoomMessage('', await journalTransport.send(blob, secs));
  },

  rooms: (): Promise<Room[]> =>
    wait(
      db.rooms
        .map(roomOut)
        .sort(
          (a, b) =>
            Number(a.spaceId !== 'open') - Number(b.spaceId !== 'open') || Number(!!a.startsAt) - Number(!!b.startsAt),
        ),
    ),
  currentRoom: (): Promise<string | null> => wait(db.inRoom, 20),
  roomView: async (id: string): Promise<RoomView | null> => {
    const r = db.rooms.find((x) => x.id === id);
    if (!r) return wait(null, 20);
    const door = db.doors[id] ?? {};
    if (door.removed?.includes('me')) throw new Error('removed');
    const here = db.inRoom === id;
    const isHost = r.hosts.includes('me');
    const msgs = db.roomMsgs[id] ?? [];
    return wait(
      {
        room: roomOut(r),
        joined: here,
        speaking: here && db.speaking,
        isHost,
        // chat starts from when you came in; earlier lines reach you only if pinned
        messages: here ? msgs.filter((m) => m.at >= db.joinedAt).map(msgOut) : [],
        pins: msgs.filter((m) => m.pinned).map(msgOut),
        notes: (db.roomNotes[id] ?? []).map((n) => ({ id: n.id, text: n.text, author: person(n.author) })),
        pinRequests: isHost ? msgs.filter((m) => m.suggested && !m.pinned).map(msgOut) : [],
        ...(!here && door.shut ? { keeper: person(r.hosts[0]!).name } : {}),
        ...(!here && door.knocks?.includes('me') ? { door: door.notNow ? 'not_now' : 'waiting' } : {}),
        knocks: here && isHost ? (door.knocks ?? []).map(person) : [],
        ...(here && r.timeAsk ? { timeAsk: { minutes: r.timeAsk.minutes, by: person(r.timeAsk.by) } } : {}),
      },
      40,
    );
  },
  /** You come in as a listener. Being in a room moves you out of any other. */
  joinRoom: async (id: string) => {
    const r = db.rooms.find((x) => x.id === id);
    if (!r || r.closing) throw new Error('not_found');
    if ((r as { locked?: boolean }).locked) throw new Error('code_needed');
    if (r.startsAt) throw new Error('not_started');
    if (db.inRoom === id) return wait({ waiting: false }, 20);
    if (db.doors[id]?.shut) {
      db.doors[id].knocks = ['me'];
      return wait({ waiting: true }, 20);
    }
    if (db.doors[id]) db.doors[id].knocks = [];
    if (r.here >= r.cap) throw new Error('full');
    leave();
    db.inRoom = id;
    db.joinedAt = Date.now();
    db.speaking = r.hosts.includes('me');
    r.here += 1;
    r.inLine = false;
    startChatter(id);
    return wait({ waiting: false }, 60);
  },
  stopWaiting: async (id: string) => {
    if (db.doors[id]) db.doors[id].knocks = [];
    return wait(true, 20);
  },
  setRoomKnock: async (on: boolean) => {
    (inRoom() as { knock?: boolean }).knock = on;
    return wait(true, 20);
  },
  answerDoor: async (who: string | null, yes: boolean) => {
    const r = inRoom();
    const door = (db.doors[r.id] ??= {});
    const them = (door.knocks ?? []).filter((k) => !who || k === who);
    door.knocks = (door.knocks ?? []).filter((k) => !them.includes(k));
    if (yes) {
      r.here += them.length;
      r.faces.push(...them);
    }
    return wait(true, 20);
  },
  removeFromRoom: async (who: string) => {
    const r = inRoom();
    r.faces = r.faces.filter((f) => f !== who);
    r.here -= 1;
    (db.doors[r.id] ??= {}).removed = [who];
    return wait(true, 20);
  },
  enterRoom: async (code: string) => {
    const r = (db.rooms as { id: string; code?: string; locked?: boolean }[]).find((x) => x.code === code);
    if (!r) throw new Error('wrong_code');
    r.locked = false;
    return wait(r.id, 40);
  },
  newRoomCode: async () => {
    const r = inRoom() as { code?: string };
    r.code = String(100_000 + ((Number(r.code ?? 0) * 7 + 12_345) % 900_000));
    return wait(r.code, 40);
  },
  toInviteToRoom: async (id: string) => {
    const r = db.rooms.find((x) => x.id === id);
    return wait(db.friends.filter((f) => !r?.faces.some((x) => x === f)).map(person));
  },
  inviteToRoom: async (_id: string, people: string[]) => wait(people.length, 40),
  roomOutside: async (id: string) => {
    const r = db.rooms.find((x) => x.id === id);
    return wait(r ? { title: r.title, spaceId: r.spaceId } : null, 40);
  },
  makeRoomPrivate: async () => {
    const r = inRoom() as { code?: string; private?: boolean };
    r.private = true;
    r.code = '482913';
    return wait(r.code, 40);
  },
  leaveRoom: async () => {
    leave();
    return wait(true, 40);
  },
  /** "Join the conversation": people can see you now, and you can write. */
  speak: async () => {
    const r = inRoom();
    db.speaking = true;
    if (!r.faces.includes('me')) r.faces.push('me');
    return wait(true, 40);
  },
  sendRoomMessage: async (text: string, voice?: VoiceRef) => {
    const r = inRoom();
    if (!db.speaking) throw new Error('listening');
    const t = text.trim();
    if (!t && !voice) throw new Error('empty');
    db.nextId += 1;
    db.roomMsgs[r.id]!.push({
      id: 'm' + db.nextId,
      author: 'me',
      text: t,
      at: Date.now(),
      pinned: false,
      suggested: false,
      ...(voice ? { voice } : {}),
    });
    return wait({ id: 'm' + db.nextId }, 40);
  },
  react: async (msgId: string, emoji: string, on: boolean) => {
    const m = roomMsg(msgId) as { reactions?: Reaction[] };
    const rest = (m.reactions ?? []).map((r) =>
      r.emoji === emoji ? { ...r, mine: on, by: [...r.by.filter((b) => b !== 'You'), ...(on ? ['You'] : [])] } : r,
    );
    if (on && !rest.some((r) => r.emoji === emoji)) rest.push({ emoji, mine: true, by: ['You'] });
    m.reactions = rest.filter((r) => r.by.length);
    return wait(true, 40);
  },
  /** Anyone can suggest a pin; only hosts pin. */
  suggestPin: async (msgId: string) => {
    const m = roomMsg(msgId);
    m.suggested = true;
    return wait(true, 40);
  },
  setPinned: async (msgId: string, pinned: boolean) => {
    const r = inRoom();
    if (!r.hosts.includes('me')) throw new Error('not_host');
    const m = roomMsg(msgId);
    m.pinned = pinned;
    m.suggested = false;
    return wait(true, 40);
  },
  dismissPin: async (msgId: string) => {
    roomMsg(msgId).suggested = false;
    return wait(true, 40);
  },
  shareRoomNote: async (text: string) => {
    const r = inRoom();
    db.nextId += 1;
    db.roomNotes[r.id] = [...(db.roomNotes[r.id] ?? []), { id: 'n' + db.nextId, author: 'me', text: text.trim() }];
    return wait(true, 40);
  },
  toggleLine: async (id: string) => {
    const r = db.rooms.find((x) => x.id === id)!;
    r.inLine = !r.inLine;
    return wait(r.inLine, 40);
  },
  moveRoom: async (id: string, starts: number) => {
    Object.assign(
      db.rooms.find((x) => x.id === id)!,
      { starts, startsAt: clock(starts) },
    );
    return wait(true, 40);
  },
  cancelRoom: async (id: string, onlyThis = false) => {
    const r = db.rooms.find((x) => x.id === id);
    if (onlyThis && r?.starts) {
      const starts = r.starts + 7 * 24 * 60 * 60_000;
      Object.assign(r, { starts, startsAt: clock(starts) });
      return wait(true, 40);
    }
    db.rooms = db.rooms.filter((x) => x.id !== id);
    return wait(true, 40);
  },
  toggleGoing: async (id: string) => {
    const r = db.rooms.find((x) => x.id === id)!;
    r.going = !r.going;
    return wait(r.going, 40);
  },
  openRoom: async (input: OpenRoomInput) => {
    const title = input.title.trim();
    if (!title) throw new Error('empty');
    if (input.cap < 2 || input.cap > 30) throw new Error('cap');
    db.nextId += 1;
    const id = 'r' + db.nextId;
    db.rooms.push({
      id,
      spaceId: input.spaceId,
      title,
      topic: input.topic.trim(),
      hosts: ['me'],
      cap: input.cap,
      faces: ['me'],
      here: 0,
      going: !!input.starts,
      inLine: false,
      closing: false,
      ...(input.starts ? { starts: input.starts, startsAt: clock(input.starts) } : {}),
      ...(input.starts ? {} : { openedAt: Date.now() }),
      endsAt: (input.starts ?? Date.now()) + (input.minutes ?? 60) * 60_000,
      ...(input.hostApprovesTime ? { hostApprovesTime: true } : {}),
      knock: input.knock ?? true,
      ...(input.private ? { private: true, code: '482913' } : {}),
      ...(input.starts && input.weekly ? { weekly: true } : {}),
    });
    db.roomMsgs[id] = [];
    db.roomNotes[id] = [];
    if (input.starts) return wait(id, 40);
    await roomsMock.joinRoom(id);
    db.speaking = true;
    return id;
  },
  setRoomAbout: async (about: { title: string; topic: string }) => {
    const r = inRoom();
    if (!r.hosts.includes('me')) throw new Error('not_host');
    Object.assign(r, about);
    return wait(true, 40);
  },
  setRoomCap: async (cap: number) => {
    const r = inRoom();
    if (!r.hosts.includes('me')) throw new Error('not_host');
    r.cap = Math.max(2, Math.min(30, Math.max(cap, r.here)));
    return wait(r.cap, 40);
  },
  moreRoomTime: async (minutes: number) => {
    const r = inRoom();
    if (!r.endsAt || r.endsAt - Date.now() > 10 * 60_000) throw new Error('not_yet');
    if (r.hostApprovesTime && !r.hosts.includes('me')) {
      r.timeAsk = { minutes, by: 'me' };
      return wait({ endsAt: r.endsAt, asked: true }, 40);
    }
    r.endsAt = Math.min(r.endsAt + minutes * 60_000, Date.now() + 2 * 3_600_000);
    delete r.timeAsk;
    return wait({ endsAt: r.endsAt, asked: false }, 40);
  },
  answerRoomTime: async (yes: boolean) => {
    const r = inRoom();
    if (!r.hosts.includes('me')) throw new Error('not_host');
    if (!r.timeAsk || !r.endsAt) throw new Error('no_ask');
    if (yes) r.endsAt = Math.min(r.endsAt + r.timeAsk.minutes * 60_000, Date.now() + 2 * 3_600_000);
    delete r.timeAsk;
    return wait(undefined, 40);
  },
  /** Everyone gets a heads-up; then nothing is kept. */
  closeRoom: async () => {
    const r = inRoom();
    if (!r.hosts.includes('me')) throw new Error('not_host');
    r.closing = true;
    r.closesAt = Date.now() + mockTiming.closeMs;
    setTimeout(() => {
      db.rooms = db.rooms.filter((x) => x.id !== r.id);
      delete db.roomMsgs[r.id];
      delete db.roomNotes[r.id];
      if (db.inRoom === r.id) leave();
    }, mockTiming.closeMs);
    return wait(true, 40);
  },
};
