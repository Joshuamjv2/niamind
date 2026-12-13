import type {
  Circle, CreateSpaceInput, Letter, MyPost, NewPostInput, OpenRoomInput, Post, PersonCard, Relation, Room, RoomView, SendLetterInput, Space, Stamps, Thread, VoiceRef,
} from './types';

/**
 * Everything the app asks of the server. The mock (mockDb.ts) implements it today; the HTTP client for the FastAPI
 * backend will implement the same interface, so swapping one for the other changes a single line in ./index.ts.
 * Calls that only acknowledge return `unknown` (the server may answer 204). Errors are thrown as Error(code), where
 * `code` is the backend's error code (e.g. 'space_cap', 'full'); screens turn codes into words.
 * See docs/API_CONTRACT.md for the endpoint each method maps to.
 */
export interface NiamindApi {
  // spaces
  spaces(): Promise<Space[]>;
  findSpaces(q?: string): Promise<Space[]>;
  joinSpace(id: string): Promise<Space['status']>;
  leaveSpace(id: string): Promise<unknown>;
  createSpace(input: CreateSpaceInput): Promise<string>;
  inviteToSpace(id: string, people: string[]): Promise<number>;

  // posts, hearts, comments
  feed(spaceId: string | undefined, muted: string[]): Promise<Post[]>;
  post(id: string): Promise<Post | null>;
  createPost(input: NewPostInput): Promise<string>;
  likePost(id: string, on: boolean): Promise<unknown>;
  likeComment(id: string, on: boolean): Promise<unknown>;
  comments(postId: string): Promise<Thread>;
  addComment(postId: string, text: string, parent?: string): Promise<string>;
  myPosts(): Promise<MyPost[]>;
  markActivitySeen(id: string): Promise<unknown>;
  setPostPrivate(id: string, isPrivate: boolean): Promise<unknown>;
  removePost(id: string): Promise<unknown>;

  // rooms (live: polled today, a websocket later)
  rooms(): Promise<Room[]>;
  currentRoom(): Promise<string | null>;
  roomView(id: string): Promise<RoomView | null>;
  joinRoom(id: string): Promise<unknown>;
  leaveRoom(): Promise<unknown>;
  speak(): Promise<unknown>;
  /** a voice note for the room you are in: the recording itself, played by everyone in the room */
  sendRoomVoice(blob: Blob, secs: number): Promise<unknown>;
  sendRoomMessage(text: string, voice?: VoiceRef): Promise<unknown>;
  suggestPin(msgId: string): Promise<unknown>;
  setPinned(msgId: string, pinned: boolean): Promise<unknown>;
  dismissPin(msgId: string): Promise<unknown>;
  shareRoomNote(text: string): Promise<unknown>;
  toggleLine(id: string): Promise<boolean>;
  toggleGoing(id: string): Promise<boolean>;
  openRoom(input: OpenRoomInput): Promise<string>;
  setRoomCap(cap: number): Promise<number>;
  closeRoom(): Promise<unknown>;

  // circle and letters
  circle(): Promise<Circle>;
  /** who someone is to you; null if you share nothing */
  personCard(id: string): Promise<PersonCard | null>;
  /** ask to be friends (you must share a space). If they asked you first, you are friends now. */
  askFriend(id: string): Promise<Relation>;
  acceptRequest(id: string): Promise<unknown>;
  /** not now: their request just goes away, nobody is told */
  declineRequest(id: string): Promise<unknown>;
  letters(): Promise<Letter[]>;
  letter(id: string): Promise<Letter | null>;
  markOpened(id: string): Promise<unknown>;
  returnLetter(id: string): Promise<unknown>;
  stamps(): Promise<Stamps>;
  sendLetter(input: SendLetterInput): Promise<unknown>;
}
