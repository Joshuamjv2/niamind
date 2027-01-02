import { isApiError } from '../http/errors';
import { clock } from './clock';
import { api as call } from '../http/client';
import { useAuth } from '@/features/auth/store';
import type {
  AskOptions,
  JoinOptions,
  Circle,
  Comment,
  Letter,
  MyPost,
  NewPostInput,
  OpenRoomInput,
  Person,
  PersonCard,
  Post,
  Relation,
  Room,
  Reaction,
  RoomMessage,
  RoomView,
  SendLetterInput,
  Space,
  Stamps,
  Thread,
  VoiceRef,
  PostPhoto,
  CreateSpaceInput,
  UpdateSpaceInput,
  ShareLinks,
  ReportKind,
  ReportReason,
  Topic,
  Interests,
  Update,
  SendLine,
  Sent,
  SentPost,
} from './types';
import type { NiamindApi as Full } from './contract';
import { postmarkOf } from './postmark';

/**
 * The real API (FastAPI): spaces, posts, hearts, comments, rooms, the circle and letters.
 * It turns the server's snake_case into the app's types, and your own id into 'me' (which the screens use).
 */

type PersonDto = { id: string; name: string; handle: string; avatar: Person['avatar'] };
type SpaceDto = {
  id: string;
  title: string;
  initial: string;
  colour: string;
  about: string;
  status: Space['status'];
  no?: Space['no'] | null;
  joined: boolean;
  mine: boolean;
  live: boolean;
  fresh: boolean;
  rules?: { title: string; detail: string }[];
  cover?: PostPhoto | null;
  picture?: PostPhoto | null;
  photos?: PostPhoto[];
  keepers?: { name: string; handle: string }[];
  can_edit?: boolean;
  can_delete?: boolean;
  removed?: 'removed' | 'asked' | null;
  topics?: string[];
  own_topics?: string[];
  new_title?: string | null;
  shown?: boolean;
  private?: boolean;
  gathering?: boolean;
  opens_with?: number;
  needs?: number;
  asked?: Space['asked'] | null;
  invited?: boolean;
  wants_in?: { person: PersonDto; words: string; at: string }[];
  known?: { person: PersonDto }[];
  known_more?: boolean;
  asking?: { person: PersonDto; words: string; reason: string; removed_at: string }[];
};
type WordsDto = {
  bg: string;
  fg: string | null;
  font: 'hand' | 'plain' | 'display';
  size: 'big' | 'small';
  align: 'center' | 'left';
};
type PostDto = {
  id: string;
  space_id: string;
  author: PersonDto;
  kind: Post['kind'];
  text: string;
  words: WordsDto | null;
  list: Post['list'] | null;
  voice: VoiceRef | null;
  photos?: PostPhoto[];
  mood: string | null;
  mine: boolean;
  private: boolean;
  liked: boolean;
  kept?: boolean;
  comment_count: number;
  like_count: number | null;
  created_at: string;
  comments_off?: boolean;
  pinned?: boolean;
  can_share?: boolean;
  share_open?: boolean | null;
  share_named?: boolean | null;
  shared?: boolean | null;
  share_count?: number | null;
};
type SentDto = { id: string; sender: PersonDto; line: SendLine | null; at: string };
type SentPostDto = SentDto & { space_title: string; inside: boolean; post: PostDto };
type MyPostDto = PostDto & { likers: PersonDto[]; new_likes: number; new_comments: number };
type RoomDto = {
  id: string;
  space_id: string;
  title: string;
  topic: string;
  hosts: PersonDto[];
  cap: number;
  here: number;
  faces: PersonDto[];
  starts_at: string | null;
  opened_at?: string | null;
  going: boolean;
  in_line: boolean;
  closing: boolean;
  closes_at?: string | null;
  space_name?: string;
  ends_at?: string | null;
  host_approves_time?: boolean;
  knock?: boolean;
  private?: boolean;
  weekly?: boolean;
  let_in?: boolean;
  code?: string | null;
};
type MessageDto = {
  id: string;
  author: PersonDto;
  text: string;
  voice: { ref: string; secs: number; url: string | null } | null;
  pinned: boolean;
  suggested: boolean;
  at: string;
  /** a server from before emojis on messages doesn't send it */
  reactions?: Reaction[];
};
type RoomViewDto = {
  room: RoomDto;
  joined: boolean;
  speaking: boolean;
  is_host: boolean;
  messages: MessageDto[];
  pins: MessageDto[];
  notes: { id: string; author: PersonDto; text: string }[];
  pin_requests: MessageDto[];
  time_ask?: { minutes: number; by: PersonDto | null } | null;
  door?: 'waiting' | 'not_now' | null;
  keeper?: string | null;
  knocks?: PersonDto[];
  listeners?: PersonDto[];
};
type LetterDto = {
  id: string;
  dir: 'in' | 'out';
  person: PersonDto;
  body: string;
  paper: Letter['paper'];
  style: Letter['style'];
  signature: string;
  deliver_at: string;
  status: Letter['status'];
  opened: boolean;
};
type CircleDto = {
  friends: PersonDto[];
  requests: {
    id: string;
    person: PersonDto;
    via: string;
    by_letter?: boolean;
    spaces?: { slug: string; title: string }[];
  }[];
  asked: PersonDto[];
  write_back?: string[];
};
type CommentDto = {
  id: string;
  post_id: string;
  author: PersonDto;
  text: string;
  parent: string | null;
  created_at: string;
  liked?: boolean;
  like_count?: number | null;
};

const meId = () => useAuth.getState().user?.id;
const who = (id: string) => (id === meId() ? 'me' : id);
const person = (p: PersonDto): Person => ({ ...p, id: who(p.id) });

/** "just now", "12 min ago", "3 h ago", "Yesterday", "4 days ago", or a date. */
export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 2 * 86_400) return 'Yesterday';
  if (s < 7 * 86_400) return `${Math.floor(s / 86_400)} days ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

const space = (s: SpaceDto): Space => ({
  id: s.id,
  title: s.title,
  initial: s.initial,
  colour: s.colour,
  about: s.about,
  status: s.status,
  joined: s.joined,
  mine: s.mine,
  ...(s.no ? { no: s.no } : {}),
  live: s.live,
  fresh: s.fresh,
  activity: '',
  rules: (s.rules ?? []).map((r) => (r.detail ? { title: r.title, detail: r.detail } : { title: r.title })),
  cover: s.cover ?? null,
  picture: (s.picture === undefined ? s.cover : s.picture) ?? null, // an older server has only the cover
  photos: s.photos ?? [],
  keepers: s.keepers ?? [],
  canEdit: s.can_edit ?? s.mine,
  canDelete: s.can_delete ?? (s.mine && s.status !== 'open'),
  ...(s.topics?.length ? { topics: s.topics } : {}),
  ...(s.own_topics?.length ? { ownTopics: s.own_topics } : {}),
  ...(s.new_title ? { newTitle: s.new_title } : {}),
  ...(s.removed ? { removed: s.removed } : {}),
  ...(s.asking?.length
    ? {
        asking: s.asking.map((a) => ({
          person: person(a.person),
          words: a.words,
          reason: a.reason,
          removedAt: a.removed_at,
        })),
      }
    : {}),
  ...(s.shown ? { shown: true } : {}),
  ...(s.private ? { private: true } : {}),
  ...(s.gathering ? { gathering: true, opensWith: s.opens_with, needs: s.needs } : {}),
  ...(s.asked ? { asked: s.asked } : {}),
  ...(s.invited ? { invited: true } : {}),
  ...(s.wants_in?.length
    ? { wantsIn: s.wants_in.map((w) => ({ person: person(w.person), words: w.words, at: w.at })) }
    : {}),
  ...(s.known?.length ? { known: s.known.map((k) => ({ person: person(k.person) })), knownMore: !!s.known_more } : {}),
});
export const spaceFromApi = space;
export const personFromApi = person;
export type { PersonDto, RoomDto, SpaceDto };

const post = (p: PostDto): Post => ({
  id: p.id,
  spaceId: p.space_id,
  authorId: who(p.author.id),
  author: person(p.author),
  kind: p.kind,
  text: p.text,
  ...(p.words
    ? {
        words: {
          bg: p.words.bg,
          ...(p.words.fg ? { fg: p.words.fg } : {}),
          font: p.words.font,
          size: p.words.size,
          align: p.words.align,
        },
      }
    : {}),
  ...(p.list ? { list: p.list } : {}),
  ...(p.voice ? { voice: p.voice } : {}),
  ...(p.photos?.length ? { photos: p.photos } : {}),
  ...(p.mood ? { mood: p.mood } : {}),
  mine: p.mine,
  private: p.private,
  liked: p.liked,
  kept: !!p.kept,
  commentCount: p.comment_count,
  ...(p.like_count != null ? { likeCount: p.like_count } : {}),
  ago: ago(p.created_at),
  createdAt: p.created_at,
  commentsOff: !!p.comments_off,
  pinned: !!p.pinned,
  canShare: !!p.can_share,
  ...(p.share_open != null ? { shareOpen: p.share_open } : {}),
  ...(p.share_named != null ? { shareNamed: p.share_named } : {}),
  ...(p.shared != null ? { shared: p.shared } : {}),
  ...(p.share_count != null ? { shareCount: p.share_count } : {}),
});

const sent = (s: SentDto): Sent => ({
  id: s.id,
  sender: person(s.sender),
  ...(s.line ? { line: s.line } : {}),
  at: s.at,
});

const comment = (c: CommentDto): Comment => ({
  id: c.id,
  postId: c.post_id,
  authorId: who(c.author.id),
  author: person(c.author),
  text: c.text,
  ago: ago(c.created_at).replace(' ago', ''),
  ...(c.parent ? { parent: c.parent } : {}),
  liked: !!c.liked,
  ...(c.like_count != null ? { likeCount: c.like_count } : {}),
});

const room = (r: RoomDto): Room => ({
  id: r.id,
  spaceId: r.space_id,
  title: r.title,
  topic: r.topic,
  hosts: r.hosts.map(person),
  cap: r.cap,
  here: r.here,
  faces: r.faces.map(person),
  ...(r.starts_at ? { startsAt: clock(r.starts_at), starts: Date.parse(r.starts_at) } : {}),
  going: r.going,
  inLine: r.in_line,
  closing: r.closing,
  ...(r.closes_at ? { closesAt: Date.parse(r.closes_at) } : {}),
  ...(r.space_name ? { spaceName: r.space_name } : {}),
  ...(r.opened_at ? { openedAt: Date.parse(r.opened_at) } : {}),
  ...(r.ends_at ? { endsAt: Date.parse(r.ends_at) } : {}),
  ...(r.host_approves_time ? { hostApprovesTime: true } : {}),
  knock: r.knock ?? true,
  ...(r.private ? { private: true, locked: r.let_in === false } : {}),
  ...(r.code ? { code: r.code } : {}),
  ...(r.weekly ? { weekly: true } : {}),
});
export const roomFromApi = room;
const message = (m: MessageDto): RoomMessage => ({
  id: m.id,
  author: person(m.author),
  text: m.text,
  at: Date.parse(m.at),
  pinned: m.pinned,
  suggested: m.suggested,
  ...(m.reactions?.length ? { reactions: m.reactions } : {}),
  ...(m.voice ? { voice: { ref: m.voice.ref, secs: m.voice.secs, ...(m.voice.url ? { url: m.voice.url } : {}) } } : {}),
});

const letter = (l: LetterDto): Letter => ({
  id: l.id,
  dir: l.dir,
  personId: who(l.person.id),
  person: person(l.person),
  body: l.body,
  paper: l.paper,
  style: l.style,
  signature: l.signature,
  status: l.status,
  opened: l.opened,
  postmark: postmarkOf(new Date(l.deliver_at)),
  when:
    l.status === 'returned'
      ? 'Came back unread'
      : l.status === 'held'
        ? `Waiting for ${l.person.name}’s yes`
        : l.status === 'sealed'
          ? 'Sealed, on its way'
          : `${l.dir === 'in' ? 'Arrived' : 'Delivered'} ${ago(l.deliver_at).toLowerCase()}`,
});

const enc = encodeURIComponent;
const missing = async <T>(p: Promise<T>): Promise<T | null> => {
  try {
    return await p;
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (status === 404 || status === 422) return null;
    throw e;
  }
};

export const httpApi = {
  spaces: async () => (await call<SpaceDto[]>('/v1/spaces?joined=true')).map(space),
  searchSpaces: async (q: string) => (await call<SpaceDto[]>(`/v1/spaces/search?q=${enc(q)}`)).map(space),
  findPeople: async (q: string) => (await call<PersonDto[]>(`/v1/people?q=${enc(q)}`)).map(person),
  closePeople: async () => (await call<PersonDto[]>('/v1/people/close')).map(person),
  searchPosts: async (q: string) => (await call<PostDto[]>(`/v1/posts/search?q=${enc(q)}`)).map(post),
  findSpaces: async (q = '') => (await call<SpaceDto[]>(`/v1/spaces/discover?q=${enc(q)}`)).map(space),
  spacesForYou: async () => (await call<SpaceDto[]>('/v1/spaces/for-you')).map(space),
  topics: () => call<Topic[]>('/v1/topics'),
  interests: () => call<Interests>('/v1/me/interests'),
  setInterests: (topics: string[], own?: string[]) =>
    call<Interests>('/v1/me/interests', { method: 'PUT', body: { topics, ...(own ? { own } : {}) } }),
  space: async (id: string) => space(await call<SpaceDto>(`/v1/spaces/${enc(id)}`)),
  joinSpace: async (id: string, { agreeRules, via, shown }: JoinOptions = {}) => {
    const body = {
      ...(agreeRules ? { agree_rules: true } : {}),
      ...(via ? { via } : {}),
      ...(shown ? { shown } : {}),
    };
    return (
      await call<{ status: Space['status'] }>(`/v1/spaces/${enc(id)}/join`, {
        method: 'POST',
        ...(Object.keys(body).length ? { body } : {}),
      })
    ).status;
  },
  askToJoin: (id: string, { words, agreeRules, via, shown }: AskOptions) =>
    call<void>(`/v1/spaces/${enc(id)}/ask`, {
      method: 'POST',
      body: { words, agree_rules: !!agreeRules, shown: !!shown, ...(via ? { via } : {}) },
    }),
  takeBackAsk: (id: string) => call<void>(`/v1/spaces/${enc(id)}/ask`, { method: 'DELETE' }),
  answerAsks: (id: string, people: string[], yes: boolean) =>
    call<void>(`/v1/spaces/${enc(id)}/asks`, { method: 'POST', body: { people, yes } }),
  friendsIn: async (id: string) => (await call<PersonDto[]>(`/v1/spaces/${enc(id)}/friends`)).map(person),
  showMeIn: (id: string, on: boolean) => call<void>(`/v1/spaces/${enc(id)}/shown`, { method: 'PUT', body: { on } }),
  updateSpace: (id: string, input: UpdateSpaceInput) =>
    call<void>(`/v1/spaces/${enc(id)}`, { method: 'PATCH', body: input }),
  deleteSpace: (id: string) => call<void>(`/v1/spaces/${enc(id)}`, { method: 'DELETE' }),
  addKeeper: (spaceId: string, handle: string) =>
    call<void>(`/v1/spaces/${enc(spaceId)}/keepers`, { method: 'POST', body: { handle } }),
  couldKeep: async (id: string, q: string) =>
    (await call<PersonDto[]>(`/v1/spaces/${enc(id)}/could-keep?q=${enc(q)}`)).map(person),
  removeKeeper: (spaceId: string, handle: string) =>
    call<void>(`/v1/spaces/${enc(spaceId)}/keepers/${enc(handle.replace(/^@/, ''))}`, { method: 'DELETE' }),
  sawSpaces: (spaces: string[]) => call<void>('/v1/spaces/seen', { method: 'POST', body: { spaces } }),
  leaveSpace: (id: string) => call<void>(`/v1/spaces/${enc(id)}/leave`, { method: 'POST' }),
  createSpace: (input: CreateSpaceInput) =>
    call<{ id: string; status: 'open' | 'waiting' }>('/v1/spaces', { method: 'POST', body: input }),
  sendSpaceAgain: (id: string) => call<void>(`/v1/spaces/${enc(id)}/send-again`, { method: 'POST' }),
  toInvite: async (id: string) => (await call<PersonDto[]>(`/v1/spaces/${enc(id)}/invites`)).map(person),
  inviteToSpace: async (id: string, people: string[]): Promise<number> => {
    await call<void>(`/v1/spaces/${enc(id)}/invites`, { method: 'POST', body: { to: people } });
    return people.length;
  },

  feed: async (spaceId: string | undefined, muted: string[], before?: string) => {
    const q = new URLSearchParams();
    if (spaceId) q.set('space', spaceId);
    else if (muted.length) q.set('muted', muted.join(','));
    if (before) q.set('before', before);
    return (await call<PostDto[]>(`/v1/feed${q.size ? `?${q}` : ''}`)).map(post);
  },
  personPosts: async (personId: string, before?: string, spaceId?: string) => {
    const q = new URLSearchParams();
    if (before) q.set('before', before);
    if (spaceId) q.set('space', spaceId);
    return (await call<PostDto[]>(`/v1/people/${enc(personId)}/posts${q.size ? `?${q}` : ''}`)).map(post);
  },
  post: async (id: string) => {
    try {
      return post(await call<PostDto>(`/v1/posts/${enc(id)}`));
    } catch (e) {
      if ((e as { status?: number }).status === 404) return null;
      throw e;
    }
  },
  createPost: async (input: NewPostInput) => {
    const { spaceId, commentsOff, ...rest } = input;
    return (
      await call<{ id: string }>('/v1/posts', {
        method: 'POST',
        body: { space_id: spaceId, text: rest.text ?? '', ...rest, ...(commentsOff ? { comments_off: true } : {}) },
      })
    ).id;
  },
  likePost: (id: string, on: boolean) => call<void>(`/v1/posts/${enc(id)}/heart`, { method: on ? 'PUT' : 'DELETE' }),
  keepPost: (id: string, on: boolean) => call<void>(`/v1/posts/${enc(id)}/keep`, { method: on ? 'PUT' : 'DELETE' }),
  keptPosts: async () => (await call<PostDto[]>('/v1/me/kept')).map(post),
  likeComment: (id: string, on: boolean) =>
    call<void>(`/v1/comments/${enc(id)}/heart`, { method: on ? 'PUT' : 'DELETE' }),
  comments: async (postId: string): Promise<Thread> => ({
    comments: (await call<{ comments: CommentDto[] }>(`/v1/posts/${enc(postId)}/comments`)).comments.map(comment),
  }),
  addComment: async (postId: string, text: string, parent?: string) =>
    (
      await call<{ id: string }>(`/v1/posts/${enc(postId)}/comments`, {
        method: 'POST',
        body: { text, ...(parent ? { parent } : {}) },
      })
    ).id,
  myPosts: async (): Promise<MyPost[]> =>
    (await call<MyPostDto[]>('/v1/me/posts')).map((p) => ({
      ...post(p),
      likers: p.likers.map(person),
      newLikes: p.new_likes,
      newComments: p.new_comments,
    })),
  markActivitySeen: (id: string) => call<void>(`/v1/me/posts/${enc(id)}/seen`, { method: 'POST' }),
  setPostPrivate: (id: string, isPrivate: boolean) =>
    call<void>(`/v1/me/posts/${enc(id)}`, { method: 'PATCH', body: { private: isPrivate } }),
  removePost: (id: string) => call<void>(`/v1/me/posts/${enc(id)}`, { method: 'DELETE' }),
  updatePost: (id: string, c: { commentsOff?: boolean; shareOpen?: boolean; pinned?: boolean }) =>
    call<void>(`/v1/me/posts/${enc(id)}`, {
      method: 'PATCH',
      body: {
        ...(c.commentsOff !== undefined ? { comments_off: c.commentsOff } : {}),
        ...(c.shareOpen !== undefined ? { share_open: c.shareOpen } : {}),
        ...(c.pinned !== undefined ? { pinned: c.pinned } : {}),
      },
    }),
  sharePost: (id: string, named?: boolean) =>
    call<ShareLinks>(`/v1/posts/${enc(id)}/share`, { method: 'POST', body: named === undefined ? {} : { named } }),
  sendPost: (id: string, to: string[], line?: SendLine) =>
    call<void>(`/v1/posts/${enc(id)}/send`, { method: 'POST', body: { to, ...(line ? { line } : {}) } }),
  sentTo: async (id: string) => (await call<{ people: string[] }>(`/v1/posts/${enc(id)}/sent`)).people,
  sentToMe: async () => (await call<SentDto[]>('/v1/me/sent')).map(sent),
  sentPost: async (sendId: string): Promise<SentPost | null> => {
    const s = await missing(call<SentPostDto>(`/v1/me/sent/${enc(sendId)}`));
    return s && { ...sent(s), spaceTitle: s.space_title, inside: s.inside, post: post(s.post) };
  },
  markSentOpened: (sendId: string) => call<void>(`/v1/me/sent/${enc(sendId)}/opened`, { method: 'POST' }),
  stopSharing: (id: string) => call<void>(`/v1/me/posts/${enc(id)}/share`, { method: 'DELETE' }),
  removeComment: (id: string) => call<void>(`/v1/comments/${enc(id)}`, { method: 'DELETE' }),
  removeFromSpace: (spaceId: string, personId: string, note = '') =>
    call<void>(`/v1/spaces/${enc(spaceId)}/members/${enc(personId)}/remove`, { method: 'POST', body: { note } }),
  appealRemoval: (spaceId: string, note = '') =>
    call<void>(`/v1/spaces/${enc(spaceId)}/appeal`, { method: 'POST', body: { note } }),
  answerAsking: (spaceId: string, personId: string, yes: boolean) =>
    call<void>(`/v1/spaces/${enc(spaceId)}/asking/${enc(personId)}/${yes ? 'yes' : 'no'}`, { method: 'POST' }),
  updates: async () => (await call<{ items: Update[] }>('/v1/updates')).items,
  updatesNew: async () => (await call<{ new: boolean }>('/v1/updates/new')).new,
  seenUpdates: () => call<void>('/v1/updates/seen', { method: 'POST' }),
  blockPerson: (id: string) => call<void>(`/v1/people/${enc(id)}/block`, { method: 'PUT' }),
  unblockPerson: (id: string) => call<void>(`/v1/people/${enc(id)}/block`, { method: 'DELETE' }),
  blocked: async () => (await call<PersonDto[]>('/v1/me/blocked')).map(person),
  report: (kind: ReportKind, id: string, reason: ReportReason, note?: string) =>
    call<void>('/v1/reports', { method: 'POST', body: { kind, id, reason, note: note?.trim() ?? '' } }),

  // rooms: polled (see features/rooms/hooks.ts); a websocket later
  rooms: async () => (await call<RoomDto[]>('/v1/rooms')).map(room),
  currentRoom: async () => (await call<{ id: string | null }>('/v1/me/room')).id,
  roomView: async (id: string): Promise<RoomView | null> => {
    try {
      const v = await call<RoomViewDto>(`/v1/rooms/${enc(id)}`);
      return {
        room: room(v.room),
        joined: v.joined,
        speaking: v.speaking,
        isHost: v.is_host,
        messages: v.messages.map(message),
        pins: v.pins.map(message),
        notes: v.notes.map((n) => ({ id: n.id, text: n.text, author: person(n.author) })),
        pinRequests: v.pin_requests.map(message),
        ...(v.door ? { door: v.door } : {}),
        ...(v.keeper ? { keeper: v.keeper } : {}),
        knocks: (v.knocks ?? []).map(person),
        listeners: (v.listeners ?? []).map(person),
        ...(v.time_ask
          ? { timeAsk: { minutes: v.time_ask.minutes, ...(v.time_ask.by ? { by: person(v.time_ask.by) } : {}) } }
          : {}),
      };
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status === 404 || status === 422) return null;
      throw e;
    }
  },
  joinRoom: async (id: string) => ({
    waiting: !!(await call<{ waiting: boolean } | undefined>(`/v1/rooms/${enc(id)}/join`, { method: 'POST' }))?.waiting,
  }),
  stopWaiting: (id: string) => call<void>(`/v1/rooms/${enc(id)}/knock`, { method: 'DELETE' }),
  setRoomKnock: (on: boolean) => call<void>('/v1/me/room/knock', { method: 'PUT', body: { on } }),
  answerDoor: (who: string | null, yes: boolean) =>
    call<void>('/v1/me/room/door', { method: 'POST', body: { who, yes } }),
  removeFromRoom: (person: string) => call<void>(`/v1/me/room/people/${enc(person)}`, { method: 'DELETE' }),
  enterRoom: async (code: string) =>
    (await call<{ id: string }>('/v1/rooms/enter', { method: 'POST', body: { code } })).id,
  newRoomCode: async () => (await call<{ code: string }>('/v1/me/room/code', { method: 'POST' })).code,
  toInviteToRoom: async (id: string) => (await call<PersonDto[]>(`/v1/rooms/${enc(id)}/invites`)).map(person),
  inviteToRoom: async (id: string, people: string[]) => {
    await call<void>(`/v1/rooms/${enc(id)}/invites`, { method: 'POST', body: { to: people } });
    return people.length;
  },
  roomOutside: async (id: string) => {
    try {
      const r = await call<{ title: string; space_id: string; starts_at: string | null }>(
        `/v1/rooms/${enc(id)}/outside`,
      );
      return { title: r.title, spaceId: r.space_id, ...(r.starts_at ? { starts: Date.parse(r.starts_at) } : {}) };
    } catch (e) {
      if (isApiError(e) && (e.status === 404 || e.status === 422)) return null;
      throw e;
    }
  },
  makeRoomPrivate: async () => (await call<{ code: string }>('/v1/me/room/private', { method: 'POST' })).code,
  leaveRoom: () => call<void>('/v1/me/room/leave', { method: 'POST' }),
  speak: () => call<void>('/v1/me/room/speak', { method: 'POST' }),
  uploadVoice: async (blob: Blob, secs: number) => {
    const v = await call<{ ref: string; secs: number; url: string | null }>(
      `/v1/voice?secs=${Math.max(1, Math.min(60, Math.round(secs)))}`,
      { method: 'POST', body: blob, timeoutMs: 60_000 },
    );
    return { ref: v.ref, secs: v.secs, ...(v.url ? { url: v.url } : {}) };
  },
  sendRoomMessage: (text: string, voice?: VoiceRef) =>
    call<{ id: string }>('/v1/me/room/messages', { method: 'POST', body: { text, ...(voice ? { voice } : {}) } }),
  sendRoomVoice: (blob: Blob, secs: number) =>
    call<{ id: string }>(`/v1/me/room/voice?secs=${Math.max(1, Math.min(60, Math.round(secs)))}`, {
      method: 'POST',
      body: blob,
      timeoutMs: 60_000,
    }),
  react: (msgId: string, emoji: string, on: boolean) =>
    call<void>(`/v1/me/room/messages/${enc(msgId)}/reaction`, { method: 'PUT', body: { emoji, on } }),
  suggestPin: (msgId: string) => call<void>(`/v1/me/room/messages/${enc(msgId)}/suggest-pin`, { method: 'POST' }),
  setPinned: (msgId: string, pinned: boolean) =>
    call<void>(`/v1/me/room/messages/${enc(msgId)}/pin`, { method: pinned ? 'PUT' : 'DELETE' }),
  dismissPin: (msgId: string) => call<void>(`/v1/me/room/messages/${enc(msgId)}/suggest-pin`, { method: 'DELETE' }),
  shareRoomNote: (text: string) => call<void>('/v1/me/room/notes', { method: 'POST', body: { text } }),
  toggleLine: async (id: string) => (await call<{ on: boolean }>(`/v1/rooms/${enc(id)}/line`, { method: 'POST' })).on,
  setRoomAbout: (about: { title: string; topic: string }) =>
    call<void>('/v1/me/room/about', { method: 'PUT', body: about }),
  moveRoom: (id: string, starts: number) =>
    call<void>(`/v1/rooms/${enc(id)}`, { method: 'PATCH', body: { starts_at: new Date(starts).toISOString() } }),
  cancelRoom: (id: string, onlyThis = false) =>
    call<void>(`/v1/rooms/${enc(id)}${onlyThis ? '?only_this=true' : ''}`, { method: 'DELETE' }),
  toggleGoing: async (id: string) => (await call<{ on: boolean }>(`/v1/rooms/${enc(id)}/going`, { method: 'POST' })).on,
  openRoom: async (input: OpenRoomInput) =>
    (
      await call<{ id: string }>('/v1/rooms', {
        method: 'POST',
        body: {
          space_id: input.spaceId,
          title: input.title,
          topic: input.topic,
          cap: input.cap,
          minutes: input.minutes ?? 60,
          host_approves_time: !!input.hostApprovesTime,
          knock: input.knock ?? true,
          ...(input.private ? { private: true } : {}),
          ...(input.starts ? { starts_at: new Date(input.starts).toISOString() } : {}),
          ...(input.starts && input.weekly ? { weekly: true } : {}),
        },
      })
    ).id,
  setRoomCap: async (cap: number) =>
    (await call<{ cap: number }>('/v1/me/room', { method: 'PATCH', body: { cap } })).cap,
  closeRoom: () => call<void>('/v1/me/room/close', { method: 'POST' }),
  /** in a room's last 10 minutes, anyone inside: never past two hours from now. Answers the new end (ms);
   *  where the host approves added time, anyone else only asks (asked: true). */
  moreRoomTime: async (minutes: number) => {
    const r = await call<{ ends_at: string; asked?: boolean }>('/v1/me/room/more-time', {
      method: 'POST',
      body: { minutes },
    });
    return { endsAt: Date.parse(r.ends_at), asked: !!r.asked };
  },
  answerRoomTime: (yes: boolean) => call<unknown>(`/v1/me/room/more-time/${yes ? 'yes' : 'no'}`, { method: 'POST' }),

  // the circle and letters
  circle: async (): Promise<Circle> => {
    const c = await call<CircleDto>('/v1/circle');
    return {
      friends: c.friends.map(person),
      asked: c.asked.map(person),
      writeBack: c.write_back ?? [],
      requests: c.requests.map((r) => ({
        id: r.id,
        personId: who(r.person.id),
        person: person(r.person),
        via: r.via,
        byLetter: !!r.by_letter,
        spaces: r.spaces ? r.spaces.map((x) => ({ id: x.slug, title: x.title })) : [],
      })),
    };
  },
  personCard: async (id: string): Promise<PersonCard | null> => {
    const c = await missing(
      call<{
        person: PersonDto;
        relation: Relation;
        request_id: string | null;
        shared: string[];
        bio?: string;
        link?: string;
        email?: string;
      }>(`/v1/people/${enc(id === 'me' ? (meId() ?? id) : id)}`),
    );
    return (
      c && {
        person: person(c.person),
        relation: c.relation,
        ...(c.request_id ? { requestId: c.request_id } : {}),
        shared: c.shared,
        bio: c.bio ?? '',
        link: c.link ?? '',
        ...(c.email ? { email: c.email } : {}),
      }
    );
  },
  askFriend: async (id: string) =>
    (await call<{ relation: Relation }>('/v1/circle/requests', { method: 'POST', body: { to: id } })).relation,
  acceptRequest: (id: string) => call<void>(`/v1/circle/requests/${enc(id)}/accept`, { method: 'POST' }),
  unfriend: (id: string) => call<void>(`/v1/circle/friends/${enc(id)}`, { method: 'DELETE' }),
  declineRequest: (id: string) => call<void>(`/v1/circle/requests/${enc(id)}`, { method: 'DELETE' }),
  letters: async () => (await call<LetterDto[]>('/v1/letters')).map(letter),
  letter: async (id: string) => {
    const l = await missing(call<LetterDto>(`/v1/letters/${enc(id)}`));
    return l && letter(l);
  },
  markOpened: (id: string) => call<void>(`/v1/letters/${enc(id)}/opened`, { method: 'POST' }),
  stamps: async (): Promise<Stamps> => {
    const s = await call<{ left: number; per_week: number; resets_at: string }>('/v1/me/stamps');
    return { left: s.left, perWeek: s.per_week, resetsAt: s.resets_at };
  },
  sendLetter: (input: SendLetterInput) =>
    call<{ id: string; held?: boolean }>('/v1/letters', { method: 'POST', body: input }),
} satisfies Full;
