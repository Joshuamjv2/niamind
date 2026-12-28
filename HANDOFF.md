# Niamind: handoff for a new conversation

Updated: 26 Dec 2026. Read this first, then ask Josh what to work on. How the code is laid out and checked is in
[CONTRIBUTING.md](CONTRIBUTING.md). What changed and when is in git.

## Who and what

- **Josh** is the solo founder, based in Kampala (UTC+3). He works on Windows.
- **Niamind** is a social app: spaces (communities), rooms (live, time-boxed), posts, letters, a private journal and an
  album. Free, 18+, not an emergency service.
- **Live:** niamind.com (website), app.niamind.com (app), api.niamind.com (API).

## Where things run

- Josh's computer: `D:\Applications\Niamind\niamind`, branch `main`. A push runs the checks in GitHub Actions and
  deploys the API to the server (docker compose, project `niamind`, behind Traefik). Migrations run on every deploy.
- Vercel deploys `web/` and `landing/`. `landing/vercel.json` passes `/spaces/…`, `/posts/…` and the spaces sitemap to
  the API.
- Photos, voice notes and backups are on Cloudflare R2. Commands for the server are in `backend/deploy/README.md`.

## How to work with Josh

- Say what you think before building. Agree on the design first, with pictures and a few options.
- Keep the existing look. Move things around instead of redesigning, unless he asks. No guiding or explanatory text.
  Home sections stay foldable. No counts.
- Explain in plain words, short, no jargon.
- He commits and pushes himself. Nothing can be written into `.github/workflows` from here; he saves those by hand.
- Never delete files: move unused ones to `_to_delete/` (git ignores it) and tell him.
- Secrets live only in git-ignored files (`backend/.env.production`, `.env`, `.env.server-command.txt`,
  `.env.legacy-backend`). They never go into chat or into files you make. Never overwrite `.env` files.

## How changes get to his computer

1. Work on a copy in the cloud workspace and run all the tests there.
2. Bring each file over from his computer and compare it, ignoring `\r`, with the last copy.
3. Only if it hasn't changed on his side, write it back.

## Decided, and why

- **The journal lives in the account** (23 Dec 2026), so it's there on any phone. It's encrypted, but with our key: the
  privacy page says so. People can put a lock of their own on it. Old pages still on a phone move when their owner says
  so (`web/src/data/journal/moving.ts`); that code can go once nobody has any left.
- **New spaces wait for the team**, then open for posts and rooms once enough people are in (`spaces/gathering.py`).
  The number (1 to 50, usually 3; 1 = nobody waits) and the approving switch are under Team › Spaces to approve. Open
  once is open for good. The app says "a few more", never how many.
- **Who sees you in a space**: only friends, and only if you switch it on for that space.
- **Reaching people needs a confirmed email**; reading, joining and the journal don't. The app asks for the 6 digits and
  then does what you were doing (`web/src/data/http/confirmFirst.ts`).
- **Taken-down posts**: photos and recordings stop opening by direct link at once; the team can put them back for 30 days.
- **Renaming an open space** waits for the team, like a new space does. The same switch turns both off.
- **Room messages** show at once while they send (`web/src/features/rooms/outbox.ts`).
- **Private spaces**: anyone can find one and read what it is; people ask, and any keeper lets them in. Someone a keeper
  invited walks in. Posts in it can't be shared or sent outside it.
- **Private rooms**: a six-digit code, like a meeting's. Only the host's link carries it; anyone else's link asks for it.
  It works for anyone on Niamind, in the space or not.
- **The bot check (Turnstile) is for signing up only**, with email or Google. Signing in and "forgot password" rely on limits.
- **Crowds**: with 200 people online at once (67 chatting) on a 2-core machine that also ran the database, answers took
  about 0.1 s; at 400 it was too slow. More API workers or cores come next.
- **Accounts never confirmed** go after 30 days, only if they are empty and unused (nothing written, no friends, no
  space, no journal), so handles come free again.
- Not doing: a "download my data" button.
- **Emojis people make**: from a photo, kept as `:name~code:` in the text; the code finds the picture. A reported one
  can be taken down by the team, and then it's gone everywhere. Emojis on room messages show who, never a number.
- **Loading**: `ui/Waiting` draws the shape of what's coming, never words; `ui/DidNotLoad` offers to try again. An empty
  page only shows once we know it's empty.
- **Planned rooms**: up to a week ahead; the host can move or cancel until it starts. Reminders (ten minutes before, and
  when it opens) are worked out by the worker when they're due (`rooms/planning.remind`), and come at night too.
- **Friends in a space**: "Sam and others are here", never a number; a tap shows everyone who lets friends see it.
- **Reported things**: the team gets our own copy of a reported recording or picture (`safety/copies.py`), there even
  if its writer deletes it, and deleted 30 days after the decision, or at once with "Delete for good". Words stay. A
  report outlives the account that sent it, without the name. "Seems under 18" and danger go to the team only, never to
  a space's keepers. "Something else" needs a few words.
- **Voice notes in a room** stay on the phone until they're sent: record, stop and listen, send or bin.
- **Live voice** is on hold: it needs money and written rules for reports first.
- **Out of a space is out of its rooms** (left or taken out, `rooms/leaving.py`): a room nobody else hosts closes with
  the usual warning, or is called off if it hadn't started. Listeners can't share notes, the same as messages.
- Two people who blocked each other still see each other's face in a room, never what the other says.
- **Letters to someone not on Niamind** (`circle/links.py`): a link that opens without an account, for 30 days, or one
  email that never quotes the letter. The address isn't kept; "Don't email me again" keeps only a scrambled mark. Whoever
  writes back becomes a friend request, and their reply waits for the yes. The page is `niamind.com/letters/<code>`.
  Inviting is one sheet (`spaces/InviteSheet.tsx`): from + anywhere, or from a space, whose invite the letter carries.
- **Inviting to a room** (`rooms/invites.py`): Invite is on a room's card and inside it. Friends get it under the bell and
  on their phone; anyone else gets `niamind.com/rooms/<id>`, which says what it's about, when and how long, never who is
  in it. They sign up, join its space, then go in. A private room: only its host invites friends (the invite is the way in); its link asks for the code, passed on apart.
  A host can make a room private, never open it again. A friend who is only listening isn't given away by the list.
- **Weekly rooms** (`rooms/weekly.py`): when one is over, next week's is planned with the same id, so its link and code
  keep working. The chat still goes. It stops when a host stops it, its starter leaves the space, or nobody comes three
  weeks running.
- People can hide who they are in a room (listening), never that someone is there. Josh decided that on 28 Dec 2026.
- **Answers carry only what the app shows.** Add a field to a response when a screen needs it, not before.
- **Members' emails**: only Josh sees one, on a person's card or profile (`User.is_owner`: on the team, second step
  given, confirmed address = `owner_email`). Never in a list, and never journals, letters or private photos: the
  privacy page promises that.
- Before saying the server is checked, run what GitHub runs, with `mypy app tests` (not only `app`): the server only
  deploys when that's green, while the app deploys on every push.

## Waiting on Josh

- Set up his own two-step sign-in and save the backup codes; set up @niamind from the Team page.
- An outside watcher (UptimeRobot, say) on `https://api.niamind.com/readyz`.
- Try the app on an iPhone: Add to Home Screen, a real notification.
- Run `email-test` and read the wording of "You were removed", "Checking in" and the three about new spaces.
- Tell members that the privacy policy and terms changed.
- Don't change or lose `SECRET_KEY`: journals can't be opened without it, everyone would be signed out and two-step
  sign-in would stop working. Keep a copy somewhere safe, away from the server.
