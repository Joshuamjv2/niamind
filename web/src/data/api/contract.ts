import type {
  AskOptions,
  JoinOptions,
  Circle,
  CreateSpaceInput,
  Letter,
  MyPost,
  Person,
  RoomOutside,
  NewPostInput,
  OpenRoomInput,
  Post,
  PersonCard,
  Relation,
  Room,
  RoomView,
  SendLetterInput,
  Space,
  Stamps,
  Thread,
  VoiceRef,
  UpdateSpaceInput,
  Topic,
  Interests,
  ShareLinks,
  ReportKind,
  ReportReason,
  Update,
  SendLine,
  Sent,
  SentPost,
} from './types';

/**
 * Everything the app asks of the server. The real one is http.ts; mockDb.ts pretends to be it, for tests.
 * Calls that only acknowledge return `unknown` (the server may answer 204). Errors are thrown as Error(code), where
 * `code` is the backend's error code (e.g. 'space_cap', 'full'); screens turn codes into words.
 * http.ts shows the endpoint each method maps to.
 */
export interface NiamindApi {
  // spaces
  spaces(): Promise<Space[]>;
  findSpaces(q?: string): Promise<Space[]>;
  /** spaces you're not in yet: about your interests first, then the liveliest */
  spacesForYou(): Promise<Space[]>;
  /** what people and spaces can be about */
  topics(): Promise<Topic[]>;
  /** what you're interested in: private, only used to suggest spaces */
  interests(): Promise<Interests>;
  setInterests(topics: string[], own?: string[]): Promise<Interests>;
  /** Search: every space by name or description (yours too), people in your circle and spaces, posts you can see. */
  searchSpaces(q: string): Promise<Space[]>;
  findPeople(q: string): Promise<Person[]>;
  /** your friends you've been in touch with most lately: the search page shows them before you type */
  closePeople(): Promise<Person[]>;
  searchPosts(q: string): Promise<Post[]>;
  /** One space, joined or not: the page its link opens. */
  space(id: string): Promise<Space>;
  /** A space with house rules needs agreeRules: true (after showing them). */
  joinSpace(id: string, options?: JoinOptions): Promise<Space['status']>;
  /** Ask to join a private space; its keepers answer. */
  askToJoin(id: string, options: AskOptions): Promise<unknown>;
  takeBackAsk(id: string): Promise<unknown>;
  /** Its keepers: let these people in, or not now. */
  answerAsks(id: string, people: string[], yes: boolean): Promise<unknown>;
  /** Your friends in it who let their friends see it. */
  friendsIn(id: string): Promise<Person[]>;
  /** Let your friends see you're in this space, or not. */
  showMeIn(id: string, on: boolean): Promise<unknown>;
  /** The starter edits their space. */
  updateSpace(id: string, input: UpdateSpaceInput): Promise<unknown>;
  /** The starter deletes their space, only before it opens. */
  deleteSpace(id: string): Promise<unknown>;
  /** Those who look after a space can ask another member to look after it too, or step someone off. */
  addKeeper(spaceId: string, handle: string): Promise<unknown>;
  /** While typing: people in it who don't look after it yet. */
  couldKeep(spaceId: string, q: string): Promise<Person[]>;
  removeKeeper(spaceId: string, handle: string): Promise<unknown>;
  leaveSpace(id: string): Promise<unknown>;
  /** You've looked at what's new in these. */
  sawSpaces(ids: string[]): Promise<unknown>;
  /** waiting: the team has a look first */
  createSpace(input: CreateSpaceInput): Promise<{ id: string; status: 'open' | 'waiting' }>;
  /** After a no: changed, and back to the team. */
  sendSpaceAgain(id: string): Promise<unknown>;
  /** Friends who aren't in it yet. */
  toInvite(id: string): Promise<Person[]>;
  inviteToSpace(id: string, people: string[]): Promise<number>;

  // posts, hearts, comments
  /** Newest first, a page at a time (FEED_PAGE). Pass the last post's id as `before` for the next, older page. */
  feed(spaceId: string | undefined, muted: string[], before?: string): Promise<Post[]>;
  /** someone's posts for their profile: only from spaces you're in too, never private ones */
  /** `spaceId` narrows it to one space you share */
  personPosts(personId: string, before?: string, spaceId?: string): Promise<Post[]>;
  post(id: string): Promise<Post | null>;
  createPost(input: NewPostInput): Promise<string>;
  likePost(id: string, on: boolean): Promise<unknown>;
  /** Keep a post to come back to (private), or let it go. */
  keepPost(id: string, on: boolean): Promise<unknown>;
  /** Your kept posts, newest kept first. */
  keptPosts(): Promise<Post[]>;
  likeComment(id: string, on: boolean): Promise<unknown>;
  comments(postId: string): Promise<Thread>;
  addComment(postId: string, text: string, parent?: string): Promise<string>;
  myPosts(): Promise<MyPost[]>;
  markActivitySeen(id: string): Promise<unknown>;
  setPostPrivate(id: string, isPrivate: boolean): Promise<unknown>;
  removePost(id: string): Promise<unknown>;
  /** Your post's switches: comments off, others may share it. */
  updatePost(id: string, changes: { commentsOff?: boolean; shareOpen?: boolean; pinned?: boolean }): Promise<unknown>;
  /** Share a post outside Niamind. Your own post: `named` shows your name on its page (others' never do). */
  sharePost(id: string, named?: boolean): Promise<ShareLinks>;
  /** Send a post to friends in your circle. The same post reaches the same friend once. */
  sendPost(id: string, to: string[], line?: SendLine): Promise<unknown>;
  /** the friends you already sent this post to */
  sentTo(id: string): Promise<string[]>;
  /** posts friends sent you that you haven't opened yet, newest first */
  sentToMe(): Promise<Sent[]>;
  /** one of them; null once it's gone */
  sentPost(sendId: string): Promise<SentPost | null>;
  markSentOpened(sendId: string): Promise<unknown>;
  /** Take your post's shared page down, whoever shared it. */
  stopSharing(id: string): Promise<unknown>;
  /** Keep someone apart from you, both ways. They aren't told. */
  /** a space's keepers: take someone out of it, with a reason for the team only */
  removeFromSpace(spaceId: string, personId: string, note?: string): Promise<unknown>;
  /** someone taken out of a space: ask its keepers to let you back, once */
  appealRemoval(spaceId: string, note?: string): Promise<unknown>;
  /** keepers only: yes, they can join again; no, final (the space is gone for them) */
  answerAsking(spaceId: string, personId: string, yes: boolean): Promise<unknown>;
  /** your updates from the last 60 days, newest first */
  updates(): Promise<Update[]>;
  /** anything since you last looked (the dot on the bell) */
  updatesNew(): Promise<boolean>;
  seenUpdates(): Promise<unknown>;
  blockPerson(id: string): Promise<unknown>;
  unblockPerson(id: string): Promise<unknown>;
  /** The people you blocked, most recent first. */
  blocked(): Promise<Person[]>;
  /** Report something to the Niamind team. It's hidden for you at once; nobody learns who reported it. */
  report(kind: ReportKind, id: string, reason: ReportReason, note?: string): Promise<unknown>;
  /** Take a comment down: one you wrote, or any on your post. */
  removeComment(id: string): Promise<unknown>;

  // rooms (live: polled today, a websocket later)
  rooms(): Promise<Room[]>;
  currentRoom(): Promise<string | null>;
  roomView(id: string): Promise<RoomView | null>;
  /** Go in. While a host is there you knock instead (`waiting`), and go in once they let you. */
  joinRoom(id: string): Promise<{ waiting: boolean }>;
  stopWaiting(id: string): Promise<unknown>;
  /** Hosts: let someone in, or everyone waiting (null), or not now. */
  answerDoor(who: string | null, yes: boolean): Promise<unknown>;
  /** Hosts: people knock and you let them in, or they come straight in. */
  setRoomKnock(on: boolean): Promise<unknown>;
  /** Hosts: out of the room you're in, for good. */
  removeFromRoom(person: string): Promise<unknown>;
  /** Give a private room's code: answers with the room, which you can now join. */
  enterRoom(code: string): Promise<string>;
  /** Hosts: a new code; the old one and links with it stop working. */
  newRoomCode(): Promise<string>;
  /** Friends you could invite to it (a friend you can see in it isn't there). */
  toInviteToRoom(id: string): Promise<Person[]>;
  inviteToRoom(id: string, people: string[]): Promise<number>;
  /** A room whose space you aren't in, from its link; null when it's gone (or private). */
  roomOutside(id: string): Promise<RoomOutside | null>;
  /** Hosts: from now on it needs a code. It can't be undone. */
  makeRoomPrivate(): Promise<string>;
  leaveRoom(): Promise<unknown>;
  speak(): Promise<unknown>;
  /** a voice note for the room you are in: the recording itself, played by everyone in the room */
  sendRoomVoice(blob: Blob, secs: number): Promise<unknown>;
  /** A voice note for a post: uploaded (and converted so every phone plays it); put the ref in the post. */
  uploadVoice(blob: Blob, secs: number): Promise<VoiceRef>;
  sendRoomMessage(text: string, voice?: VoiceRef): Promise<unknown>;
  /** Put an emoji on a message, or take yours off. */
  react(msgId: string, emoji: string, on: boolean): Promise<unknown>;
  suggestPin(msgId: string): Promise<unknown>;
  setPinned(msgId: string, pinned: boolean): Promise<unknown>;
  dismissPin(msgId: string): Promise<unknown>;
  shareRoomNote(text: string): Promise<unknown>;
  toggleLine(id: string): Promise<boolean>;
  toggleGoing(id: string): Promise<boolean>;
  /** Its host, before it starts: another time (ms), or not at all. Whoever is coming is told. */
  moveRoom(id: string, starts: number): Promise<unknown>;
  /** `onlyThis`: a weekly room skips this week. Otherwise it stops for good. */
  cancelRoom(id: string, onlyThis?: boolean): Promise<unknown>;
  openRoom(input: OpenRoomInput): Promise<string>;
  setRoomCap(cap: number): Promise<number>;
  /** Its host, while it's on: its name, and what it's about. */
  setRoomAbout(about: { title: string; topic: string }): Promise<unknown>;
  closeRoom(): Promise<unknown>;
  /** where the host approves added time, anyone else only asks (asked: true, endsAt unchanged) */
  moreRoomTime(minutes: number): Promise<{ endsAt: number; asked: boolean }>;
  /** hosts only: yes or no to the time someone asked for */
  answerRoomTime(yes: boolean): Promise<unknown>;

  // circle and letters
  circle(): Promise<Circle>;
  /** who someone is to you; null if you share nothing */
  personCard(id: string): Promise<PersonCard | null>;
  /** ask to be friends (you must share a space). If they asked you first, you are friends now. */
  askFriend(id: string): Promise<Relation>;
  acceptRequest(id: string): Promise<unknown>;
  unfriend(id: string): Promise<unknown>;
  /** not now: their request just goes away, nobody is told */
  declineRequest(id: string): Promise<unknown>;
  letters(): Promise<Letter[]>;
  letter(id: string): Promise<Letter | null>;
  markOpened(id: string): Promise<unknown>;
  stamps(): Promise<Stamps>;
  sendLetter(input: SendLetterInput): Promise<unknown>;
}
