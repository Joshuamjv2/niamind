import { COMMENTS, DISCOVER, FRIENDS, LETTERS, LIKES_ON, ME, PEOPLE, POSTS, REQUESTS, ROOMS, ROOM_CHATTER, ROOM_NOTES, ROOM_PINS, SEEN, SPACES } from '@/mocks/data';
import { SPACE_ABOUT_MIN, SPACE_CAP, SPACE_MIN_MEMBERS, STAMPS_PER_WEEK, type CreateSpaceInput, type UpdateSpaceInput } from './types';
import { postmarkOf } from './postmark';
import { FEED_PAGE } from './feedPage';

/** Sample posts are an hour apart, counting back from when the app loaded. */
const SAMPLE_START = Date.now();
import type { Circle, Comment, Letter, PersonCard, Relation, Stamps, MyPost, NewPostInput, OpenRoomInput, Person, Post, Room, RoomMessage, RoomView, SendLetterInput, Space, Thread, VoiceRef, ReportKind, ReportReason } from './types';

/** In-memory stand-in for the FastAPI backend. Swap the functions in ./index.ts for real calls later. */
const fresh = () => ({
  letters: LETTERS.map((l) => ({ ...l })),
  friends: [...FRIENDS],
  requests: REQUESTS.map((r) => ({ ...r })),
  stamps: 3,
  asked: [] as string[],
  nextId: 100,
  spaces: [...SPACES, ...DISCOVER].map((s) => ({ ...s })),
  posts: POSTS.map((p) => ({ ...p })),
  liked: new Set<string>(),
  kept: [] as string[],
  likesOn: structuredClone(LIKES_ON),
  likedComments: new Set<string>(),
  seen: structuredClone(SEEN),
  comments: COMMENTS.map((c) => ({ ...c })),
  rooms: ROOMS.map(({ endsIn, ...r }) => ({ ...r, hosts: [...r.hosts], faces: [...r.faces], going: !!r.going, inLine: false, closing: false, ...(endsIn ? { endsAt: Date.now() + endsIn * 60_000 } : {}) })) as {
    id: string; spaceId: string; title: string; topic: string; hosts: string[]; cap: number; faces: string[]; here: number; going: boolean; inLine: boolean; closing: boolean; closesAt?: number; startsAt?: string; endsAt?: number; hostApprovesTime?: boolean; timeAsk?: { minutes: number; by: string };
  }[],
  roomMsgs: Object.fromEntries(ROOMS.map((r) => [r.id, (ROOM_PINS[r.id] ?? []).map((m, i) => ({ id: `${r.id}-pin${i}`, author: m.author, text: m.text, at: i, pinned: true, suggested: false }))])) as Record<string, { id: string; author: string; text: string; at: number; pinned: boolean; suggested: boolean; voice?: VoiceRef }[]>,
  roomNotes: Object.fromEntries(ROOMS.map((r) => [r.id, (ROOM_NOTES[r.id] ?? []).map((n, i) => ({ id: `${r.id}-n${i}`, ...n }))])) as Record<string, { id: string; author: string; text: string }[]>,
  inRoom: null as string | null,
  joinedAt: 0,
  blocked: [] as string[],
  reported: new Set<string>(),
  speaking: false,
  chatterAt: 0,
});
const db = fresh();
/** Tests start each case from the same pretend server. */
export const resetMockDb = () => {
  stopChatter();
  Object.assign(db, fresh());
};

/** How long the pretend person takes to answer you. Tests set it to 0. */
export const mockTiming = { replyMs: 4000, chatterMs: 9000, closeMs: 60_000, inviteMs: 3000 };
let chatter: ReturnType<typeof setInterval> | undefined;
const stopChatter = () => clearInterval(chatter);
const startChatter = (roomId: string) => {
  stopChatter();
  chatter = setInterval(() => {
    const lines = ROOM_CHATTER[roomId] ?? [];
    if (db.inRoom !== roomId || !lines.length) return stopChatter();
    const line = lines[db.chatterAt++ % lines.length]!;
    db.nextId += 1;
    db.roomMsgs[roomId]!.push({ id: 'm' + db.nextId, author: line.author, text: line.text, at: Date.now(), pinned: false, suggested: false });
  }, mockTiming.chatterMs);
};

const wait = <T,>(v: T, ms = 120): Promise<T> => new Promise((r) => setTimeout(() => r(structuredClone(v)), ms));
const person = (id: string): Person => (id === 'me' ? ME : PEOPLE.find((p) => p.id === id)!);
const commentsOn = (postId: string) => db.comments.filter((c) => c.postId === postId);
const withState = (p: (typeof db.posts)[number]): Post => ({
  ...p,
  author: person(p.authorId),
  liked: db.liked.has(p.id),
  kept: db.kept.includes(p.id),
  commentCount: commentsOn(p.id).length,
  ...(p.mine ? { likeCount: (db.likesOn[p.id] ?? []).length } : {}),
  commentsOff: !!p.commentsOff,
  canShare: !p.private && (!!p.mine || (p.shareOpen ?? true)),
  ...(p.mine ? { shareOpen: p.shareOpen ?? true, shareNamed: !!p.shareNamed, shared: !!p.shared, shareCount: p.shareCount ?? 0 } : {}),
});
/** someone you blocked, or something you reported: out of sight for you */
const hiddenPost = (p: (typeof db.posts)[number]) => !p.mine && (db.blocked.includes(p.authorId) || db.reported.has(`post:${p.id}`));
const ownPost = (id: string) => {
  const p = db.posts.find((x) => x.id === id);
  if (!p?.mine) throw new Error('not_yours');
  return p;
};
const letterOut = (l: (typeof db.letters)[number]): Letter => ({ ...l, person: person(l.personId), postmark: postmarkOf(new Date()) });
function nextMonday(now = new Date()) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));
  return d.toISOString();
}
const roomOut = (r: (typeof db.rooms)[number]): Room => {
  const { hosts, faces, startsAt, timeAsk: _ask, ...rest } = r as typeof r & { startsAt?: string };
  const spaceName = rest.spaceId === 'open' ? 'The porch' : (SPACES.find((s) => s.id === rest.spaceId)?.title ?? '');
  return { ...rest, spaceName, ...(startsAt ? { startsAt } : {}), hosts: hosts.map(person), faces: faces.map(person) };
};
const msgOut = (m: { id: string; author: string; text: string; at: number; pinned: boolean; suggested: boolean; voice?: VoiceRef }): RoomMessage => ({ ...m, author: person(m.author) });
const inRoom = () => {
  const r = db.rooms.find((x) => x.id === db.inRoom);
  if (!r) throw new Error('not_in_room');
  return r;
};
const roomMsg = (id: string) => {
  const m = (db.roomMsgs[db.inRoom ?? ''] ?? []).find((x) => x.id === id);
  if (!m) throw new Error('not_found');
  return m;
};
function leave() {
  const r = db.rooms.find((x) => x.id === db.inRoom);
  if (r) {
    r.here = Math.max(0, r.here - 1);
    r.faces = r.faces.filter((f) => f !== 'me');
  }
  db.inRoom = null;
  db.speaking = false;
  stopChatter();
}
function bumpMembers(s: (typeof db.spaces)[number], n: number) {
  if (s.status !== 'forming') return;
  s.members = (s.members ?? 0) + n;
  if (s.members >= SPACE_MIN_MEMBERS) {
    s.status = 'open';
    s.activity = 'Just opened';
    delete s.members;
  }
}
const REPLIES = ['Thank you. That means a lot.', 'I needed that today.', 'Same here, honestly.', 'Really kind of you to say.'];

const MOCK_TOPICS = [
  { id: 'reading', name: 'Reading & books' },
  { id: 'drawing', name: 'Drawing & art' },
  { id: 'walking', name: 'Walks & the city' },
  { id: 'sleep', name: 'Late nights & sleep' },
  { id: 'worry', name: 'Worry & overthinking' },
];

export const mockApi = {
  /** The open spaces you are in. */
  spaces: (): Promise<Space[]> => wait(db.spaces.filter((s) => s.joined && s.status === 'open')),
  /** Everything you could join, plus forming spaces you are waiting on. */
  space: async (id: string): Promise<Space> => {
    const s = db.spaces.find((x) => x.id === id);
    if (!s) throw new Error('not_found');
    return wait({ ...s }, 40);
  },
  searchSpaces: (q: string): Promise<Space[]> => {
    const t = q.trim().toLowerCase();
    return wait(t ? db.spaces.filter((s) => s.title.toLowerCase().includes(t) || s.about.toLowerCase().includes(t)).sort((a, b) => Number(!!b.joined) - Number(!!a.joined)).map((s) => ({ ...s })) : []);
  },
  findPeople: (q: string): Promise<Person[]> => {
    const t = q.trim().replace(/^@/, '').toLowerCase();
    return wait(t ? PEOPLE.filter((p) => (p.name.toLowerCase().includes(t) || p.handle.toLowerCase().includes(t))).slice(0, 20) : []);
  },
  closePeople: (): Promise<Person[]> => wait(db.friends.slice(0, 6).map(person)),
  searchPosts: (q: string): Promise<Post[]> => {
    const t = q.trim().toLowerCase();
    return wait(t.length < 2 ? [] : db.posts.filter((p) => !p.private && (p.text ?? '').toLowerCase().includes(t)).slice(0, 20).map(withState));
  },
  spacesForYou: (): Promise<Space[]> => wait(db.spaces.filter((s) => !s.joined).slice(0, 8).map((s) => ({ ...s }))),
  topics: () => wait(MOCK_TOPICS),
  findSpaces: (q = ''): Promise<Space[]> => {
    const t = q.trim().toLowerCase();
    return wait(
      db.spaces
        .filter((s) => !(s.joined && s.status === 'open'))
        .filter((s) => !t || `${s.title} ${s.about}`.toLowerCase().includes(t))
        .sort((a, b) => Number(!a.mine) - Number(!b.mine) || Number(!a.joined) - Number(!b.joined) || a.title.localeCompare(b.title)),
    );
  },
  /** Open: you are in. Forming: you are on the waiting list, and it opens when enough people want it. */
  joinSpace: async (id: string, agreeRules = false) => {
    const s = db.spaces.find((x) => x.id === id);
    if (!s) throw new Error('not_found');
    if (s.joined) return wait(s.status, 20);
    if (s.rules?.length && !agreeRules) throw new Error('rules_unagreed');
    if (s.status === 'open' && db.spaces.filter((x) => x.joined && x.status === 'open').length >= SPACE_CAP) throw new Error('space_cap');
    s.joined = true;
    if (s.status === 'forming') bumpMembers(s, 1);
    return wait(s.status, 60);
  },
  leaveSpace: async (id: string) => {
    const s = db.spaces.find((x) => x.id === id);
    if (!s?.joined) return wait(true, 20);
    if (s.mine && s.status === 'forming') throw new Error('starter');
    s.joined = false;
    if (s.status === 'forming') s.members = Math.max(0, (s.members ?? 1) - 1);
    return wait(true, 60);
  },
  /** A new space starts forming with you in it. It opens at SPACE_MIN_MEMBERS. */
  createSpace: async (input: CreateSpaceInput) => {
    const title = input.title.trim();
    if (title.length < 3) throw new Error('title_short');
    if (db.spaces.some((s) => s.title.toLowerCase() === title.toLowerCase())) throw new Error('title_taken');
    db.nextId += 1;
    const id = 's' + db.nextId;
    if (input.about.trim().length < SPACE_ABOUT_MIN) throw new Error('about_short');
    db.spaces.push({ id, title, initial: input.mark ?? title[0]!.toUpperCase(), colour: input.colour, about: input.about.trim(), status: 'forming', joined: true, mine: true, members: 1, live: false, activity: 'Forming', rules: input.rules ?? [], cover: null, photos: [], canEdit: true, canDelete: true });
    return wait(id, 80);
  },
  updateSpace: async (id: string, input: UpdateSpaceInput) => {
    const s = db.spaces.find((x) => x.id === id);
    if (!s) throw new Error('not_found');
    if (!(s.canEdit ?? s.mine)) throw new Error('not_yours');
    if (input.about !== undefined && input.about.trim().length < SPACE_ABOUT_MIN) throw new Error('about_short');
    if (input.title !== undefined) s.title = input.title.trim();
    if (input.about !== undefined) s.about = input.about.trim();
    if (input.colour !== undefined) s.colour = input.colour;
    if (input.mark !== undefined) s.initial = input.mark;
    if (input.rules !== undefined) s.rules = input.rules;
    if (input.cover === null) s.cover = null; // offline there is nowhere to fetch an uploaded photo from
    if (input.photos) s.photos = (s.photos ?? []).filter((p) => input.photos!.includes(p.id));
    return wait(true, 60);
  },
  addKeeper: async (spaceId: string, handle: string) => {
    const s = db.spaces.find((x) => x.id === spaceId);
    const h = handle.startsWith('@') ? handle : `@${handle}`;
    if (!s) throw new Error('not_found');
    s.keepers = [...(s.keepers ?? []).filter((k) => k.handle !== h), { name: h.slice(1), handle: h }];
    return wait(true, 40);
  },
  removeKeeper: async (spaceId: string, handle: string) => {
    const s = db.spaces.find((x) => x.id === spaceId);
    const h = handle.startsWith('@') ? handle : `@${handle}`;
    if (s) s.keepers = (s.keepers ?? []).filter((k) => k.handle !== h);
    return wait(true, 40);
  },
  deleteSpace: async (id: string) => {
    const s = db.spaces.find((x) => x.id === id);
    if (!s) throw new Error('not_found');
    if (!s.mine) throw new Error('not_yours');
    if (s.status !== 'forming') throw new Error('space_open');
    db.spaces = db.spaces.filter((x) => x.id !== id);
    return wait(true, 60);
  },
  /** Invite people from your circle. (Here they say yes a few seconds later, so the opening can be seen.) */
  inviteToSpace: async (id: string, people: string[]) => {
    const s = db.spaces.find((x) => x.id === id);
    if (!s || s.status !== 'forming') throw new Error('not_forming');
    const fresh = people.filter((p) => db.friends.includes(p));
    fresh.forEach((_, i) => setTimeout(() => bumpMembers(s, 1), mockTiming.inviteMs * (i + 1)));
    return wait(fresh.length, 60);
  },
  feed: (spaceId: string | undefined, muted: string[], before?: string): Promise<Post[]> => {
    const all = db.posts
      .map((p, i) => ({ ...p, createdAt: p.createdAt ?? new Date(SAMPLE_START - i * 3_600_000).toISOString() }))
      .filter((p) => !p.private && !hiddenPost(p) && (spaceId ? p.spaceId === spaceId : !muted.includes(p.spaceId)));
    const from = before ? all.findIndex((p) => p.id === before) + 1 : 0;
    return wait((before && from === 0 ? [] : all.slice(from, from + FEED_PAGE)).map(withState));
  },

  personPosts: (personId: string): Promise<Post[]> =>
    wait(db.posts.filter((p) => !p.private && !hiddenPost(p) && p.authorId === personId).map(withState)),

  post: (id: string): Promise<Post | null> => {
    const p = db.posts.find((x) => x.id === id && (!x.private || x.mine) && !hiddenPost(x));
    return wait(p ? withState(p) : null, 40);
  },

  keepPost: (id: string, on: boolean) => {
    db.kept = on ? [id, ...db.kept.filter((x) => x !== id)] : db.kept.filter((x) => x !== id);
    return wait(true, 40);
  },
  keptPosts: (): Promise<Post[]> =>
    wait(db.kept.map((id) => db.posts.find((p) => p.id === id)).filter((p): p is (typeof db.posts)[number] => !!p).map(withState)),

  /** A heart is private: the person who posted sees who, nobody sees a total. */
  likePost: (id: string, on: boolean) => {
    if (on) db.liked.add(id);
    else db.liked.delete(id);
    return wait(true, 40);
  },
  // the mock keeps the sound on this device (the real API uploads it)
  uploadVoice: async (blob: Blob, secs: number) => {
    const { deviceTransport } = await import('@/features/voice/transport');
    return deviceTransport.send(blob, secs);
  },
  sendRoomVoice: async (blob: Blob, secs: number) => {
    const { deviceTransport } = await import('@/features/voice/transport');
    return mockApi.sendRoomMessage('', await deviceTransport.send(blob, secs));
  },

  likeComment: (id: string, on: boolean) => {
    if (on) db.likedComments.add(id);
    else db.likedComments.delete(id);
    return wait(true, 40);
  },
  comments: (postId: string): Promise<Thread> =>
    wait({
      comments: commentsOn(postId).filter((c) => c.authorId === 'me' || (!db.blocked.includes(c.authorId) && !db.reported.has(`comment:${c.id}`))).map((c): Comment => ({
        ...c,
        author: person(c.authorId),
        liked: db.likedComments.has(c.id),
        ...(c.authorId === 'me' ? { likeCount: db.likedComments.has(c.id) ? 1 : 0 } : {}),
      })),
    }),
  addComment: (postId: string, text: string, parent?: string) => {
    const t = text.trim();
    if (!t) return Promise.reject(new Error('empty'));
    const post = db.posts.find((p) => p.id === postId);
    if (!post) return Promise.reject(new Error('not_found'));
    if (post.commentsOff) return Promise.reject(new Error('comments_off'));
    db.nextId += 1;
    const id = 'c' + db.nextId;
    db.comments.push({ id, postId, authorId: 'me', text: t, ago: 'now', ...(parent ? { parent } : {}) });
    // Someone answers a little later, so the conversation can be tried end to end.
    const root = parent ? db.comments.find((c) => c.id === parent) : undefined;
    const who = root && root.authorId !== 'me' ? root.authorId : post.mine ? 'amina' : post.authorId;
    setTimeout(() => {
      db.nextId += 1;
      db.comments.push({ id: 'c' + db.nextId, postId, authorId: who, text: REPLIES[db.nextId % REPLIES.length]!, ago: 'now', parent: parent ?? id });
    }, mockTiming.replyMs);
    return wait(id, 60);
  },

  createPost: async (input: NewPostInput) => {
    db.nextId += 1;
    const id = 'p' + db.nextId;
    const { photos: _ids, ...rest } = input; // offline there is nowhere to fetch uploaded photos from
    db.posts.unshift({ id, authorId: 'me', mine: true, ago: 'just now', createdAt: new Date().toISOString(), ...rest });
    return wait(id, 80);
  },

  // ---------- rooms ----------
  rooms: (): Promise<Room[]> =>
    wait(
      db.rooms
        .map(roomOut)
        .sort((a, b) => Number(a.spaceId !== 'open') - Number(b.spaceId !== 'open') || Number(!!a.startsAt) - Number(!!b.startsAt)),
    ),
  currentRoom: (): Promise<string | null> => wait(db.inRoom, 20),
  roomView: async (id: string): Promise<RoomView | null> => {
    const r = db.rooms.find((x) => x.id === id);
    if (!r) return wait(null, 20);
    const here = db.inRoom === id;
    const isHost = r.hosts.includes('me');
    const msgs = db.roomMsgs[id] ?? [];
    return wait({
      room: roomOut(r),
      joined: here,
      speaking: here && db.speaking,
      isHost,
      // chat starts from when you came in; earlier lines reach you only if pinned
      messages: here ? msgs.filter((m) => m.at >= db.joinedAt).map(msgOut) : [],
      pins: msgs.filter((m) => m.pinned).map(msgOut),
      notes: (db.roomNotes[id] ?? []).map((n) => ({ id: n.id, text: n.text, author: person(n.author) })),
      pinRequests: isHost ? msgs.filter((m) => m.suggested && !m.pinned).map(msgOut) : [],
      ...(here && r.timeAsk ? { timeAsk: { minutes: r.timeAsk.minutes, by: person(r.timeAsk.by) } } : {}),
    }, 40);
  },
  /** You come in as a listener. Being in a room moves you out of any other. */
  joinRoom: async (id: string) => {
    const r = db.rooms.find((x) => x.id === id);
    if (!r || r.closing) throw new Error('not_found');
    if (r.startsAt) throw new Error('not_started');
    if (db.inRoom === id) return wait(true, 20);
    if (r.here >= r.cap) throw new Error('full');
    leave();
    db.inRoom = id;
    db.joinedAt = Date.now();
    db.speaking = r.hosts.includes('me');
    r.here += 1;
    r.inLine = false;
    startChatter(id);
    return wait(true, 60);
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
    db.roomMsgs[r.id]!.push({ id: 'm' + db.nextId, author: 'me', text: t, at: Date.now(), pinned: false, suggested: false, ...(voice ? { voice } : {}) });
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
    db.rooms.push({ id, spaceId: input.spaceId, title, topic: input.topic.trim(), hosts: ['me'], cap: input.cap, faces: ['me'], here: 0, going: false, inLine: false, closing: false, endsAt: Date.now() + (input.minutes ?? 60) * 60_000, ...(input.hostApprovesTime ? { hostApprovesTime: true } : {}) });
    db.roomMsgs[id] = [];
    db.roomNotes[id] = [];
    await mockApi.joinRoom(id);
    db.speaking = true;
    return id;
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

  /** Your posts with what happened on them. Only you get this. */
  myPosts: (): Promise<MyPost[]> =>
    wait(
      db.posts.filter((p) => p.mine).map((p): MyPost => {
        const likers = (db.likesOn[p.id] ?? []).map(person);
        const seen = db.seen[p.id] ?? { likes: 0, comments: 0 };
        const n = commentsOn(p.id).filter((c) => c.authorId !== 'me').length;
        return { ...withState(p), likers, newLikes: Math.max(0, likers.length - seen.likes), newComments: Math.max(0, n - seen.comments) };
      }),
    ),
  markActivitySeen: async (id: string) => {
    const p = ownPost(id);
    db.seen[p.id] = { likes: (db.likesOn[p.id] ?? []).length, comments: commentsOn(p.id).filter((c) => c.authorId !== 'me').length };
    return wait(true, 40);
  },
  setPostPrivate: async (id: string, isPrivate: boolean) => {
    ownPost(id).private = isPrivate;
    return wait(true, 60);
  },
  updatePost: async (id: string, c: { commentsOff?: boolean; shareOpen?: boolean }) => {
    const p = ownPost(id);
    if (c.commentsOff !== undefined) p.commentsOff = c.commentsOff;
    if (c.shareOpen !== undefined) p.shareOpen = c.shareOpen;
    return wait(true, 60);
  },
  sharePost: async (id: string, named?: boolean) => {
    const p = db.posts.find((x) => x.id === id);
    if (!p || p.private || (!p.mine && p.shareOpen === false)) throw new Error('not_shareable');
    if (p.mine) {
      p.shared = true;
      if (named !== undefined) p.shareNamed = named;
    }
    return wait({ url: `https://niamind.com/posts/${id}`, image: `https://api.niamind.com/p/posts/${id}/image.png` }, 60);
  },
  stopSharing: async (id: string) => {
    const p = ownPost(id);
    p.shared = false;
    p.shareOpen = false;
    return wait(true, 60);
  },
  blockPerson: async (id: string) => {
    if (!db.blocked.includes(id)) db.blocked.unshift(id);
    db.friends = db.friends.filter((f) => f !== id);
    db.requests = db.requests.filter((r) => r.personId !== id);
    db.asked = db.asked.filter((a) => a !== id);
    return wait(true, 60);
  },
  unblockPerson: async (id: string) => {
    db.blocked = db.blocked.filter((b) => b !== id);
    return wait(true, 60);
  },
  blocked: async () => wait(db.blocked.map(person)),
  report: async (kind: ReportKind, id: string, _reason: ReportReason, _note?: string) => {
    db.reported.add(`${kind}:${id}`);
    return wait(true, 60);
  },
  removeComment: async (id: string) => {
    const c = db.comments.find((x) => x.id === id);
    const p = c && db.posts.find((x) => x.id === c.postId);
    if (!c || (c.authorId !== 'me' && !p?.mine)) throw new Error('not_yours');
    db.comments = db.comments.filter((x) => x.id !== id && x.parent !== id);
    return wait(true, 60);
  },
  removePost: async (id: string) => {
    ownPost(id);
    db.posts = db.posts.filter((p) => p.id !== id);
    db.comments = db.comments.filter((c) => c.postId !== id);
    return wait(true, 60);
  },
  circle: (): Promise<Circle> =>
    wait({ friends: db.friends.map(person), requests: db.requests.map((r) => ({ ...r, person: person(r.personId) })), asked: db.asked.map(person) }),
  personCard: async (id: string): Promise<PersonCard | null> => {
    if (![...PEOPLE, ME].some((p) => p.id === id) || db.blocked.includes(id)) return wait(null);
    const req = db.requests.find((r) => r.personId === id);
    const relation: Relation = id === 'me' ? 'me' : db.friends.includes(id) ? 'friends' : db.asked.includes(id) ? 'asked' : req ? 'asking' : 'none';
    return wait({ person: person(id), relation, ...(req ? { requestId: req.id } : {}), shared: id === 'me' ? [] : ['Night owls'] });
  },
  askFriend: async (id: string): Promise<Relation> => {
    if (db.friends.includes(id)) return wait('friends');
    const req = db.requests.find((r) => r.personId === id);
    if (req) {
      db.requests = db.requests.filter((r) => r !== req);
      db.friends.push(id);
      return wait('friends');
    }
    if (!db.asked.includes(id)) db.asked.push(id);
    return wait('asked');
  },
  declineRequest: (id: string) => {
    db.requests = db.requests.filter((x) => x.id !== id);
    return wait(true);
  },
  acceptRequest: (id: string) => {
    const r = db.requests.find((x) => x.id === id);
    if (r) {
      db.requests = db.requests.filter((x) => x.id !== id);
      db.friends.push(r.personId);
    }
    return wait(true);
  },
  // like the server: a letter you sent leaves your side once it has arrived (unless it came back)
  letters: (): Promise<Letter[]> => wait(db.letters.filter((l) => !(l.dir === 'out' && l.status === 'delivered')).map(letterOut)),
  letter: (id: string): Promise<Letter | null> => {
    const l = db.letters.find((x) => x.id === id);
    return wait(l ? letterOut(l) : null);
  },
  markOpened: (id: string) => {
    const l = db.letters.find((x) => x.id === id);
    if (l) l.opened = true;
    return wait(true, 30);
  },
  stamps: (): Promise<Stamps> => wait({ left: db.stamps, perWeek: STAMPS_PER_WEEK, resetsAt: nextMonday() }),
  sendLetter: (input: SendLetterInput) => {
    if (db.stamps < 1) return Promise.reject(new Error('no_stamps'));
    if (!db.friends.includes(input.to)) return Promise.reject(new Error('not_friends'));
    db.stamps -= 1;
    db.nextId += 1;
    db.letters.unshift({ id: 'l' + db.nextId, dir: 'out', personId: input.to, body: input.body, paper: input.paper, style: input.style, signature: input.signature, when: 'Sealed', status: 'sealed', opened: true });
    return wait(true);
  },
};
