# Niamind web ↔ API contract

The web app talks to the server only through `api` (`src/data/api/index.ts`), typed by `NiamindApi`
(`src/data/api/contract.ts`). Today `api` is the in-memory mock (`mockDb.ts`). To go live, write an HTTP client
that implements `NiamindApi` against the endpoints below and assign it to `api`. Nothing else in the app changes.

Conventions (same as the backend's accounts module):

- Base URL `VITE_API_URL`, paths under `/v1`, JSON, `Authorization: Bearer <access token>` (the auth client already
  refreshes and retries once on 401).
- Errors are `{"error": {"code", "message", "details"}}`; the client throws `Error(code)` and screens turn codes into
  words (for example `features/spaces/messages.ts`).
- "ack" means the screen ignores the body, so `204 No Content` is fine.
- No member counts, like counts or follower counts are ever returned, except a forming space's progress
  toward `SPACE_MIN_MEMBERS` (8) and, to a post's own author only, who liked it.

## What is live

With `VITE_USE_MOCKS=false` and `VITE_MOCK_DATA=false`, everything goes to the real API (`src/data/api/http.ts`) and
no sample data is mixed in. The one call without a backend yet is `inviteToSpace` (it says it is not available).
For a populated local database, run `python -m app.cli demo` in the API.

## Spaces

| Method | Endpoint | Returns / notes |
|---|---|---|
| `spaces()` | `GET /v1/spaces?joined=true` | open spaces you are in |
| `findSpaces(q)` | `GET /v1/spaces/discover?q=` | spaces you could join, plus forming ones you wait on; mine first |
| `joinSpace(id)` | `POST /v1/spaces/{id}/join` | `"open"` (you are in) or `"forming"` (waiting list). `space_cap` at 12 |
| `leaveSpace(id)` | `POST /v1/spaces/{id}/leave` | ack. `starter` if you started a forming space |
| `createSpace(input)` | `POST /v1/spaces` | new id; status `forming`, members 1. `title_short`, `title_taken` |
| `inviteToSpace(id, people)` | `POST /v1/spaces/{id}/invites` | number of invites sent (friends only). `not_forming` |

A forming space opens itself when members reach `SPACE_MIN_MEMBERS`; the server decides, the client just refetches.

## Posts, hearts, comments

| Method | Endpoint | Returns / notes |
|---|---|---|
| `feed(space, muted)` | `GET /v1/feed?space=&muted=a,b` | posts with `liked` (yours) and `commentCount` |
| `post(id)` | `GET /v1/posts/{id}` | one post, or 404 → `null` |
| `createPost(input)` | `POST /v1/posts` | new id. `kind`: words, list, voice (photo comes with media) |
| `likePost(id, on)` | `PUT` / `DELETE /v1/posts/{id}/heart` | ack. Hearts are private; no totals anywhere |
| `comments(postId)` | `GET /v1/posts/{id}/comments` | `{ comments }`, roots and replies (`parent`) |
| `addComment(postId, text, parent?)` | `POST /v1/posts/{id}/comments` | new id |
| `myPosts()` | `GET /v1/me/posts` | your posts with `likers` (only you see them) and new-activity counts |
| `markActivitySeen(id)` | `POST /v1/me/posts/{id}/seen` | ack |
| `setPostPrivate(id, on)` | `PATCH /v1/me/posts/{id}` `{private}` | ack |
| `removePost(id)` | `DELETE /v1/me/posts/{id}` | ack; the server also purges its media |

## Rooms (live)

Polled today (`refetchInterval`); a WebSocket per room later. Nothing in a room is stored after it closes, except
notes people saved to their own notebook. A closed room gets a one-minute heads-up, then the worker deletes it with
its chat; an empty room goes after ten minutes. The porch never closes, and its chat is cleared after six hours.
A room holds 2 to 30 people. Voice notes go to `POST /v1/me/room/voice?secs=` with the recording as the body (`sendRoomVoice`); the answer's `voice.url` is where everyone plays it, and the file is deleted with the room's chat. Rooms open only inside an open space you are in (`forbidden` otherwise). `startsAt` comes back as an ISO time and
the app shows it as "9 pm".

| Method | Endpoint | Returns / notes |
|---|---|---|
| `rooms()` | `GET /v1/rooms` | rooms in your spaces plus the porch; `here`, `cap`, `startsAt`, `going`, `inLine` |
| `currentRoom()` | `GET /v1/me/room` | the one room you are in, or `null` |
| `roomView(id)` | `GET /v1/rooms/{id}` | chat since you joined, pins, shared notes; pin requests for hosts |
| `joinRoom(id)` | `POST /v1/rooms/{id}/join` | leaves any other room. `full`, `not_started` |
| `leaveRoom()` | `POST /v1/me/room/leave` | ack |
| `speak()` | `POST /v1/me/room/speak` | listener → speaker |
| `sendRoomMessage(text, voice?)` | `POST /v1/me/room/messages` | `listening` if not speaking |
| `suggestPin` / `setPinned` / `dismissPin` | `POST /v1/me/room/messages/{id}/suggest-pin` · `PUT/DELETE .../pin` · `DELETE .../suggest-pin` | pin is host-only: `not_host` |
| `shareRoomNote(text)` | `POST /v1/me/room/notes` | ack |
| `toggleLine(id)` / `toggleGoing(id)` | `POST /v1/rooms/{id}/line` · `POST /v1/rooms/{id}/going` | the new state |
| `openRoom(input)` | `POST /v1/rooms` | new id; you host and speak. cap 4–30 |
| `setRoomCap(cap)` / `closeRoom()` | `PATCH /v1/me/room` · `POST /v1/me/room/close` | host-only |

## Circle and letters

Friends form only between people who share an open space. Declining is silent. Letters go only to friends, cost one
stamp (10 a week, fresh every Monday in your own time zone), and arrive at the next post (8 am or 5 pm in the
reader's time zone, at least half an hour after sealing). A reader can send a letter back unread.

| Method | Endpoint | Returns / notes |
|---|---|---|
| `circle()` | `GET /v1/circle` | `friends`, `requests` (asking you, with where you met), `asked` (waiting on them) |
| `personCard(id)` | `GET /v1/people/{id}` | `relation` (me, friends, asked, asking, none), `shared` spaces; 404 if you share nothing |
| `askFriend(id)` | `POST /v1/circle/requests` `{to}` | `asked`, or `friends` if they had asked you. `forbidden` with no shared space |
| `acceptRequest(id)` / `declineRequest(id)` | `POST /v1/circle/requests/{id}/accept` · `DELETE /v1/circle/requests/{id}` | ack |
| — | `DELETE /v1/circle/asked/{personId}` · `DELETE /v1/circle/friends/{personId}` | take back a request · unfriend |
| `letters()` / `letter(id)` | `GET /v1/letters` · `GET /v1/letters/{id}` | yours, and ones to you that have arrived |
| `markOpened(id)` / `returnLetter(id)` | `POST /v1/letters/{id}/opened` · `POST /v1/letters/{id}/return` | `already_opened` |
| `stamps()` | `GET /v1/me/stamps` | `{left, per_week, resets_at}` |
| `sendLetter(input)` | `POST /v1/letters` | `{id, deliver_at}`. `no_stamps`, `not_friends` |

## Stays on the device (never sent)

Journal pages and drafts, quick notes, to-dos and reminders, the album, affirmations and their recordings,
voice notes (until an upload transport exists: `features/voice/transport.ts`), kept-post snippets, and
appearance (theme and fonts: `features/appearance`, stored as `{ v, theme, font }`, ready to move to a
`user_settings` row later).

## Seeding for a fresh start

The mock's spaces, discoverable spaces and rooms (`src/mocks/data.ts`) are a good first seed for the backend:
the 10 spaces (open), 4 forming spaces, 2 more open ones, and the porch room run by the Niamind team.
