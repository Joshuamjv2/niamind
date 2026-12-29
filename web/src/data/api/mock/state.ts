/** The pretend server's memory, and the small helpers every part of it uses. */
import {
  COMMENTS,
  DISCOVER,
  FRIENDS,
  LETTERS,
  LIKES_ON,
  ME,
  PEOPLE,
  POSTS,
  REQUESTS,
  ROOMS,
  ROOM_CHATTER,
  ROOM_NOTES,
  ROOM_PINS,
  SEEN,
  SPACES,
} from '@/mocks/data';
import { postmarkOf } from '../postmark';
import type {
  KnownPerson,
  Letter,
  Person,
  SendLine,
  Update,
  Post,
  Room,
  Reaction,
  RoomMessage,
  VoiceRef,
  Topic,
} from '../types';

/** Sample posts are an hour apart, counting back from when the app loaded. */
export const SAMPLE_START = Date.now();

const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
const fresh = () => ({
  /** a few sample updates for the bell */
  updates: [
    { id: 'u1', kind: 'letter', data: { who: 'Sam' }, at: ago(0.2), new: true },
    { id: 'u2', kind: 'space_opened', data: { space: 'walks', title: 'Slow walks' }, at: ago(0.1), new: true },
    { id: 'u5', kind: 'letter_arrived', data: { who: 'Amina' }, at: ago(28), new: false },
    {
      id: 'u3',
      kind: 'space_declined',
      data: { space: 'late', title: 'Football at 2am', reason: 'name' },
      at: ago(30),
      new: false,
    },
    { id: 'u4', kind: 'report_handled', data: {}, at: ago(54), new: false },
  ] as Update[],
  /** posts friends sent you, and who you sent posts to */
  sent: [{ id: 'sent1', from: 'sam', postId: 'p6', line: 'thought', at: ago(1), opened: false, inside: false }] as {
    id: string;
    from: string;
    postId: string;
    line?: SendLine;
    at: string;
    opened: boolean;
    inside: boolean;
  }[],
  sentOut: {} as Record<string, string[]>,
  updatesSeen: ago(26) as string | null,
  letters: LETTERS.map((l) => ({ ...l })),
  friends: [...FRIENDS],
  requests: REQUESTS.map((r) => ({ ...r })),
  stamps: 3,
  asked: [] as string[],
  nextId: 100,
  spaces: [...SPACES, ...DISCOVER].map((s) => ({
    ...s,
    topics: s.topics ?? MOCK_SPACE_TOPICS[s.id] ?? [],
    ...(MOCK_KNOWN[s.id] ? { known: MOCK_KNOWN[s.id] } : {}),
  })),
  interests: { topics: [] as string[], own: [] as string[] },
  posts: POSTS.map((p) => ({ ...p })),
  liked: new Set<string>(),
  kept: [] as string[],
  likesOn: structuredClone(LIKES_ON),
  likedComments: new Set<string>(),
  seen: structuredClone(SEEN),
  comments: COMMENTS.map((c) => ({ ...c })),
  rooms: ROOMS.map(({ endsIn, ...r }) => ({
    ...r,
    hosts: [...r.hosts],
    faces: [...r.faces],
    going: !!r.going,
    inLine: false,
    closing: false,
    ...(endsIn ? { endsAt: Date.now() + endsIn * 60_000 } : {}),
  })) as {
    id: string;
    spaceId: string;
    title: string;
    topic: string;
    hosts: string[];
    cap: number;
    faces: string[];
    here: number;
    going: boolean;
    inLine: boolean;
    closing: boolean;
    closesAt?: number;
    startsAt?: string;
    starts?: number;
    openedAt?: number;
    endsAt?: number;
    hostApprovesTime?: boolean;
    knock?: boolean;
    timeAsk?: { minutes: number; by: string };
  }[],
  roomMsgs: Object.fromEntries(
    ROOMS.map((r) => [
      r.id,
      (ROOM_PINS[r.id] ?? []).map((m, i) => ({
        id: `${r.id}-pin${i}`,
        author: m.author,
        text: m.text,
        at: i,
        pinned: true,
        suggested: false,
      })),
    ]),
  ) as Record<
    string,
    { id: string; author: string; text: string; at: number; pinned: boolean; suggested: boolean; voice?: VoiceRef }[]
  >,
  roomNotes: Object.fromEntries(
    ROOMS.map((r) => [r.id, (ROOM_NOTES[r.id] ?? []).map((n, i) => ({ id: `${r.id}-n${i}`, ...n }))]),
  ) as Record<string, { id: string; author: string; text: string }[]>,
  inRoom: null as string | null,
  joinedAt: 0,
  /** the door of each room: who knocks (`me`: you), who's removed, and whether its host answers knocks */
  doors: {} as Record<string, { knocks?: string[]; removed?: string[]; shut?: boolean; notNow?: boolean }>,
  blocked: [] as string[],
  reported: new Set<string>(),
  speaking: false,
  chatterAt: 0,
});
export const MOCK_TOPICS: Topic[] = [
  { id: 'reading', name: 'Reading & books', kind: 'enjoy' },
  { id: 'drawing', name: 'Drawing & art', kind: 'enjoy' },
  { id: 'walking', name: 'Walks & the city', kind: 'enjoy' },
  { id: 'making', name: 'Making things', kind: 'enjoy' },
  { id: 'nature', name: 'Nature & gardening', kind: 'enjoy' },
  { id: 'animals', name: 'Animals', kind: 'enjoy' },
  { id: 'faith', name: 'Faith', kind: 'enjoy' },
  { id: 'parenting', name: 'Parenting', kind: 'life' },
  { id: 'work', name: 'Work & money', kind: 'life' },
  { id: 'new-place', name: 'New in town', kind: 'life' },
  { id: 'sleep', name: 'Late nights & sleep', kind: 'life' },
  { id: 'worry', name: 'Worry & overthinking', kind: 'life' },
  { id: 'missing', name: 'Missing someone', kind: 'life' },
  { id: 'slowing', name: 'Slowing down', kind: 'life' },
];
/** what the sample spaces are about */
const MOCK_SPACE_TOPICS: Record<string, string[]> = {
  night: ['sleep'],
  scared: ['work', 'making'],
  grief: ['missing'],
  work: ['work'],
  walks: ['walking', 'slowing'],
  garden: ['nature'],
  creative: ['making', 'drawing'],
  parents: ['parenting'],
  pets: ['animals'],
  moving: ['new-place', 'walking'],
  money: ['work'],
  faith: ['faith'],
  morning: ['slowing', 'sleep'],
  home: ['new-place', 'missing'],
};

/** Friends in a few sample spaces. */
const who = (id: string) => PEOPLE.find((p) => p.id === id)!;
const MOCK_KNOWN: Record<string, KnownPerson[]> = {
  money: [{ person: who('sam') }, { person: who('amara') }],
  faith: [{ person: who('sam') }],
  night: [{ person: who('sam') }, { person: who('amara') }],
};

export const db = fresh();
/** Tests start each case from the same pretend server. */
export const resetMockDb = () => {
  stopChatter();
  Object.assign(db, fresh());
};

/** How long the pretend person takes to answer you. Tests set it to 0. */
export const mockTiming = { replyMs: 4000, chatterMs: 9000, closeMs: 60_000 };
let chatter: ReturnType<typeof setInterval> | undefined;
const stopChatter = () => clearInterval(chatter);
export const startChatter = (roomId: string) => {
  stopChatter();
  chatter = setInterval(() => {
    const lines = ROOM_CHATTER[roomId] ?? [];
    if (db.inRoom !== roomId || !lines.length) return stopChatter();
    const line = lines[db.chatterAt++ % lines.length]!;
    db.nextId += 1;
    db.roomMsgs[roomId]!.push({
      id: 'm' + db.nextId,
      author: line.author,
      text: line.text,
      at: Date.now(),
      pinned: false,
      suggested: false,
    });
  }, mockTiming.chatterMs);
};

export const wait = <T>(v: T, ms = 120): Promise<T> => new Promise((r) => setTimeout(() => r(structuredClone(v)), ms));
export const person = (id: string): Person => (id === 'me' ? ME : PEOPLE.find((p) => p.id === id)!);
export const commentsOn = (postId: string) => db.comments.filter((c) => c.postId === postId);
export const withState = (p: (typeof db.posts)[number]): Post => ({
  ...p,
  author: person(p.authorId),
  liked: db.liked.has(p.id),
  kept: db.kept.includes(p.id),
  commentCount: commentsOn(p.id).length,
  ...(p.mine ? { likeCount: (db.likesOn[p.id] ?? []).length } : {}),
  commentsOff: !!p.commentsOff,
  pinned: !!p.pinned,
  canShare: !p.private && (!!p.mine || (p.shareOpen ?? true)),
  ...(p.mine
    ? { shareOpen: p.shareOpen ?? true, shareNamed: !!p.shareNamed, shared: !!p.shared, shareCount: p.shareCount ?? 0 }
    : {}),
});
/** someone you blocked, or something you reported: out of sight for you */
export const hiddenPost = (p: (typeof db.posts)[number]) =>
  !p.mine && (db.blocked.includes(p.authorId) || db.reported.has(`post:${p.id}`));
export const ownPost = (id: string) => {
  const p = db.posts.find((x) => x.id === id);
  if (!p?.mine) throw new Error('not_yours');
  return p;
};
export const letterOut = (l: (typeof db.letters)[number]): Letter => ({
  ...l,
  person: person(l.personId),
  postmark: postmarkOf(new Date()),
});
export function nextMonday(now = new Date()) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));
  return d.toISOString();
}
export const roomOut = (r: (typeof db.rooms)[number]): Room => {
  const { hosts, faces, startsAt, timeAsk: _ask, ...rest } = r as typeof r & { startsAt?: string };
  const spaceName = rest.spaceId === 'open' ? 'The porch' : (SPACES.find((s) => s.id === rest.spaceId)?.title ?? '');
  return {
    ...rest,
    spaceName,
    ...(startsAt ? { startsAt, starts: rest.starts ?? new Date().setHours(21, 0, 0, 0) } : {}),
    hosts: hosts.map(person),
    faces: faces.map(person),
  };
};
export const msgOut = (m: {
  id: string;
  author: string;
  text: string;
  at: number;
  pinned: boolean;
  suggested: boolean;
  voice?: VoiceRef;
  reactions?: Reaction[];
}): RoomMessage => ({ ...m, author: person(m.author) });
export const inRoom = () => {
  const r = db.rooms.find((x) => x.id === db.inRoom);
  if (!r) throw new Error('not_in_room');
  return r;
};
export const roomMsg = (id: string) => {
  const m = (db.roomMsgs[db.inRoom ?? ''] ?? []).find((x) => x.id === id);
  if (!m) throw new Error('not_found');
  return m;
};
export function leave() {
  const r = db.rooms.find((x) => x.id === db.inRoom);
  if (r) {
    r.here = Math.max(0, r.here - 1);
    r.faces = r.faces.filter((f) => f !== 'me');
  }
  db.inRoom = null;
  db.speaking = false;
  stopChatter();
}
export const REPLIES = [
  'Thank you. That means a lot.',
  'I needed that today.',
  'Same here, honestly.',
  'Really kind of you to say.',
];
