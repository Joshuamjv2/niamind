import type { Media } from './dto';
import type { DrawnAvatar } from '@/ui';
import type { LetterStyle, PaperTint } from '@/paper';

export type Person = { id: string; name: string; handle: string; avatar: DrawnAvatar };
/** A soft cap on how many spaces one person keeps, so each one stays meaningful. */
export const SPACE_CAP = 12;

/** Someone removed from a space, asking its keepers to let them back. `reason` is the keeper's own. */
export type AskingBack = { person: Person; words: string; reason: string; removedAt: string };
/** Why the team didn't approve a space. */
export type NoReason = 'same' | 'name' | 'about' | 'not_for_us';
/** A space. It never shows how many people are in it. */
export type Space = {
  id: string;
  title: string;
  /** its letter or emoji; empty: our small drawing */
  initial: string;
  /** the photo that stands for it in lists, over either */
  picture?: PostPhoto | null;
  colour: string;
  about: string;
  /** waiting (for the team) and declined ones are only ever seen by their starter and the team */
  status: 'open' | 'waiting' | 'declined';
  /** declined: what the team said */
  no?: { reason: NoReason; words: string };
  /** you are in it */
  joined: boolean;
  /** you started it */
  mine?: boolean;
  live: boolean;
  activity: string;
  /** posts you have not seen yet (a yes/no, never a number) */
  fresh?: boolean;
  /** house rules, shown before anyone joins */
  /** what it's about: topic ids from the team's list (public) */
  topics?: string[];
  /** its starter's own words for what it's about, waiting for the team (only for those who can edit) */
  ownTopics?: string[];
  /** a new name waiting for the team; `title` stays up until then (only for those who can edit) */
  newTitle?: string;
  rules?: Rule[];
  /** a cover photo the starter chose */
  cover?: PostPhoto | null;
  /** up to SPACE_PHOTOS_MAX pictures of what it's about */
  photos?: PostPhoto[];
  /** the people the Niamind team put in charge of it */
  keepers?: Keeper[];
  /** you may change it: its starter, a keeper, or the team */
  canEdit?: boolean;
  /** you may delete it: its starter before it opens, or the team */
  canDelete?: boolean;
  /** people ask to join, and a keeper lets them in */
  private?: boolean;
  /** it can be joined, but posts and rooms open once enough people are in it */
  gathering?: boolean;
  /** while gathering: how many people it opens with, and how many of them are still to come */
  opensWith?: number;
  needs?: number;
  /** you asked to join this private one; after a "not now" you can ask again in a week */
  asked?: 'waiting' | 'not_now';
  /** a keeper of this private one invited you: you can just join */
  invited?: boolean;
  /** only for its starter and keepers: people asking to join, the longest wait first */
  wantsIn?: WantsIn[];
  /** only for someone its keepers took out of it: then asked them to come back */
  removed?: 'removed' | 'asked';
  /** only for its starter and keepers: people they removed who asked to come back */
  asking?: AskingBack[];
  /** you're in it, and let your friends see that */
  shown?: boolean;
  /** friends of yours in it who let friends see (at most three; never a count) */
  known?: KnownPerson[];
  /** there are other friends besides these */
  knownMore?: boolean;
};
/** `agreeRules`: to its house rules. `via`: they came from its public page. `shown`: friends may see they're in it. */
export type JoinOptions = { agreeRules?: boolean; via?: 'page'; shown?: boolean };
export type AskOptions = JoinOptions & { words: string };
/** Someone asking to join a private space. */
type WantsIn = { person: Person; words: string; at: string };
/** A friend of yours in a space. */
export type KnownPerson = { person: Person };
/** A room, before you're in its space. No title from a private space. */
export type RoomOutside = { title: string; spaceId: string; starts?: number };
type Keeper = { name: string; handle: string };
/** A house rule: a short title, and a line on what it means here if that helps. */
export type Rule = { title: string; detail?: string };

/** At least this many characters about a space, so people know what they are joining. */
export const SPACE_ABOUT_MIN = 40;
export const SPACE_ABOUT_MAX = 280;
export const SPACE_RULES_MAX = 8;
export const SPACE_PHOTOS_MAX = 6;

export type CreateSpaceInput = {
  title: string;
  about: string;
  private?: boolean;
  colour: string;
  /** one letter or one emoji; the first letter of the name if left out */
  mark?: string;
  /** our small drawing instead of either */
  ours?: boolean;
  /** photos uploaded through the media API: what stands for it in lists, and what goes across the top of it */
  picture?: string;
  cover?: string;
  rules?: Rule[];
  /** photos uploaded through the media API, in order; when editing, the whole set (left out = removed) */
  photos?: string[];
  /** up to 3 from the team's list */
  topics?: string[];
  /** your own words, when the list has nothing that fits */
  own_topics?: string[];
};
/** Only the fields given change. cover or picture: null removes that photo. */
export type UpdateSpaceInput = Partial<Omit<CreateSpaceInput, 'cover' | 'picture'>> & {
  cover?: string | null;
  picture?: string | null;
};

type PostKind = 'words' | 'photo' | 'list' | 'voice';
export type Post = {
  id: string;
  spaceId: string;
  authorId: string;
  /** who wrote it (the feed brings this along, so the app never needs a list of everyone) */
  author: Person;
  kind: PostKind;
  mood?: string;
  text?: string;
  words?: {
    bg: string;
    fg?: string;
    font: 'hand' | 'plain' | 'display';
    size?: 'big' | 'small';
    align?: 'center' | 'left';
  };
  /** photos, in the order the author chose (words posts can carry up to 4) */
  photos?: PostPhoto[];
  list?: { title: string; items: string[] };
  /** kind voice: your own recording */
  voice?: VoiceRef;
  ago: string;
  /** when it was posted (ISO time); used to tell new posts from ones you have seen */
  createdAt?: string;
  /** yours: only you see who liked it */
  mine?: boolean;
  /** yours, pulled out of the space: only you can see it */
  private?: boolean;
  /** did you heart it (private: nobody sees a total) */
  liked?: boolean;
  /** in your kept posts (only you know) */
  kept?: boolean;
  commentCount: number;
  /** How many hearts. Only ever set on your own posts: on anyone else's you see your own heart and nothing more. */
  likeCount?: number;
  /** the author turned comments off: what was said stays, nobody adds more */
  commentsOff?: boolean;
  /** first on its author's profile */
  pinned?: boolean;
  /** you may share it outside Niamind (its link and picture) */
  canShare?: boolean;
  /** Only on your own posts: others may share it, your name shows on its shared page, its page is up, and how many people shared it. */
  shareOpen?: boolean;
  shareNamed?: boolean;
  shared?: boolean;
  shareCount?: number;
};

/** What can be reported to the Niamind team, and why. */
export type ReportKind = 'post' | 'comment' | 'message' | 'letter' | 'person' | 'emoji';
export type ReportReason = 'unkind' | 'sexual' | 'spam' | 'danger' | 'underage' | 'other';

/** The ready lines that can go with a post you send to a friend. */
export type SendLine = 'thought' | 'helped' | 'smile';
/** A post a friend sent you, before you open it. */
export type Sent = { id: string; sender: Person; line?: SendLine; at: string };
/** …and opened. Outside its space (`inside: false`) you see what it says, not who wrote it. */
export type SentPost = Sent & { spaceTitle: string; inside: boolean; post: Post };

/** Where a shared post lives outside Niamind: the page people open and its picture. */
export type ShareLinks = { url: string; image: string };

/** A ready photo as a post shows it: sizes to pick from, its shape and its average colour. */
export type PostPhoto = Pick<Media, 'id' | 'width' | 'height' | 'placeholder' | 'alt_text' | 'variants'>;

export type Comment = {
  id: string;
  postId: string;
  authorId: string;
  author: Person;
  text: string;
  ago: string;
  parent?: string;
  /** did you heart it */
  liked?: boolean;
  /** how many hearts: only ever set on your own comments */
  likeCount?: number;
};
export type Thread = { comments: Comment[] };
/** One of your posts, with the activity only you can see. */
export type MyPost = Post & { likers: Person[]; newLikes: number; newComments: number };

/** A small live room inside a space. Nothing in it is kept when it closes, except notes people take with them. */
export type Room = {
  id: string;
  /** 'open' for the porch, which belongs to no space */
  spaceId: string;
  title: string;
  topic: string;
  hosts: Person[];
  cap: number;
  here: number;
  faces: Person[];
  /** set when the room has not started yet: "Starts 9 pm" */
  startsAt?: string;
  /** the same moment (ms) */
  starts?: number;
  going?: boolean;
  inLine?: boolean;
  closing?: boolean;
  /** when a closing room is gone (ms): its heads-up counts down to this */
  closesAt?: number;
  /** the space's name, for showing beside the room ("The porch" for the porch) */
  spaceName?: string;
  /** when it opened (ms), once it has */
  openedAt?: number;
  /** when it ends (ms). Not set for the porch, which stays open */
  endsAt?: number;
  /** chosen on opening: added time waits for a host to say yes */
  hostApprovesTime?: boolean;
  /** false: people come straight in; otherwise a host in the room lets them in */
  knock?: boolean;
  /** again every week, at the same time */
  weekly?: boolean;
  /** people come in with a code (or a link with it) */
  private?: boolean;
  /** private, and you have not given its code */
  locked?: boolean;
  /** a private room's code: only its hosts have it */
  code?: string;
};
/** Room lengths to pick from when opening one; people inside can add time in its last 10 minutes. */
export const ROOM_LENGTHS = [15, 30, 60, 120] as const;
export const ROOM_MORE_TIME = [15, 30, 60] as const;
/** The last minutes of a room, when people inside can add time. */
export const ROOM_ADD_TIME_MS = 10 * 60_000;
/** A voice note as the server sees it: a reference and a length. See features/voice/transport.ts. */
/** A voice note. `url` is set when it lives on the server (room voice notes) and can be played anywhere. */
export type VoiceRef = { ref: string; secs: number; url?: string };
/** An emoji on a message. `by` is first names, for when you tap the message. Never shown as a number. */
export type Reaction = { emoji: string; mine: boolean; by: string[] };
export type RoomMessage = {
  id: string;
  author: Person;
  text: string;
  at: number;
  pinned: boolean;
  suggested?: boolean;
  voice?: VoiceRef;
  reactions?: Reaction[];
};
type RoomNote = { id: string; author: Person; text: string };
/** What you see of a room. Chat starts from when you came in; pins and shared notes catch you up. */
/** Someone asked for more time in a room where the host approves it. */
type TimeAsk = { minutes: number; by?: Person };
export type RoomView = {
  room: Room;
  joined: boolean;
  speaking: boolean;
  isHost: boolean;
  messages: RoomMessage[];
  pins: RoomMessage[];
  notes: RoomNote[];
  pinRequests: RoomMessage[];
  timeAsk?: TimeAsk;
  /** you aren't in: you knocked and wait, or a host said not now */
  door?: 'waiting' | 'not_now';
  /** the host who'd let you in; none: nobody has to */
  keeper?: string;
  /** its hosts only: who's at the door, and who's in it without speaking */
  knocks?: Person[];
  listeners?: Person[];
};
export type OpenRoomInput = {
  /** people come in with a code */
  private?: boolean;
  title: string;
  topic: string;
  spaceId: string;
  cap: number;
  minutes?: (typeof ROOM_LENGTHS)[number];
  hostApprovesTime?: boolean;
  /** false: people come straight in; otherwise a host in the room lets them in */
  knock?: boolean;
  /** later: when it starts (ms). Without it, now */
  starts?: number;
  /** a planned one: again every week */
  weekly?: boolean;
};
export type NewPostInput = {
  spaceId: string;
  kind: 'words' | 'list' | 'voice';
  text?: string;
  words?: Post['words'];
  list?: Post['list'];
  voice?: VoiceRef;
  mood?: string;
  photos?: string[];
  commentsOff?: boolean;
};

type LetterStatus = 'sealed' | 'held' | 'delivered' | 'returned';
export type Letter = {
  id: string;
  dir: 'in' | 'out';
  personId: string;
  /** who wrote it (in) or who it is for (out) */
  person: Person;
  body: string;
  paper: PaperTint;
  style: LetterStyle;
  signature: string;
  when: string;
  /** the date on the postmark, e.g. "10 Dec" */
  postmark: string;
  status: LetterStatus;
  opened: boolean;
};
/** A fresh set every Monday (in your own time zone). */
export type Stamps = { left: number; perWeek: number; resetsAt: string };
export const STAMPS_PER_WEEK = 10;
/** Two people is a room too: meet in a context instead of texting all day. */
export const ROOM_CAP_MIN = 2;
export const ROOM_CAP_MAX = 30;
export const ROOM_TOPIC_MAX = 500;
export type Relation = 'me' | 'friends' | 'asked' | 'asking' | 'none';
/** Someone you share a space with, as they are to you. */
export type PersonCard = {
  person: Person;
  relation: Relation;
  requestId?: string;
  shared: string[];
  bio?: string;
  link?: string;
  /** only Niamind's owner gets this */
  email?: string;
};

/** `spaces`: every open space you are both in now (`via` is the one they asked from). */
type FriendRequest = { id: string; personId: string; via: string; spaces: SpaceRef[]; byLetter?: boolean };
export type SpaceRef = { id: string; title: string };
export type Circle = {
  friends: Person[];
  requests: (FriendRequest & { person: Person })[];
  /** people you asked, still waiting */ asked: Person[];
  /** of those, whoever's letter brought you here: you can write already */ writeBack?: string[];
};
export type SendLetterInput = { to: string; body: string; paper: PaperTint; style: LetterStyle; signature: string };

/** Something people and spaces can be about, from one list the team keeps. */
/** `kind`: its group, things people enjoy or what's going on in their life */
export type Topic = { id: string; name: string; kind?: 'enjoy' | 'life' };
/** What you picked from the list, and words you wrote yourself (waiting for the team to sort). Private. */
export type Interests = { topics: string[]; own: string[] };

/** Something worth telling you about, under the bell. Calm on purpose: never likes or comments. */
export type Update = {
  id: string;
  kind:
    | 'letter'
    | 'letter_arrived'
    | 'asked_back'
    | 'friend_request'
    | 'space_opened'
    | 'space_asked'
    | 'space_declined'
    | 'space_name_asked'
    | 'space_renamed'
    | 'space_name_no'
    | 'space_ask'
    | 'space_let_in'
    | 'space_not_now'
    | 'removed'
    | 'let_back'
    | 'report_handled'
    | 'post_back'
    | 'comment_back'
    | 'post_sent'
    | 'emoji_sent'
    | 'friend_yes'
    | 'space_invite'
    | 'room_invite'
    | 'room_skip'
    | 'room_soon'
    | 'room_open'
    | 'room_moved'
    | 'room_off';
  data: {
    letter?: string;
    room?: string;
    starts_at?: string;
    who?: string;
    /** who it is: their id */
    person?: string;
    /** approved, but it opens once a few more people are in it */
    gathering?: boolean;
    via?: string;
    space?: string;
    title?: string;
    name?: string;
    /** others too */
    more?: boolean;
    reason?: NoReason;
    post?: string;
    send?: string;
    /** the code of one a friend sent you */
    emoji?: string;
    line?: SendLine;
  };
  at: string;
  /** since you last looked */
  new: boolean;
};
