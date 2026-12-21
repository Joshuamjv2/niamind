# Niamind: handoff for a new conversation

Updated: 19 Dec 2026. Read this first, then ask Josh what to work on.

## Who and what

- **Josh** is the solo founder of Niamind, based in Kampala (East Africa Time, UTC+3). He works on Windows.
- **Niamind** is a social app for mental health: spaces (communities), rooms (live, time-boxed), posts, letters, a private journal and an album.
  - Free.
  - Not an emergency service.
  - Brand words: "Intention together", "Mental health, it's health".
- **Live sites:**
  - Website: https://niamind.com (it redirects to www.niamind.com).
  - App: https://app.niamind.com
  - API: https://api.niamind.com

## Where the code is

Josh's computer: `D:\Applications\Niamind\niamind`. The git origin is `https://github.com/Joshuamjv2/niamind.git`, branch `main`.

| Folder | What |
|---|---|
| `backend/` | FastAPI, async SQLAlchemy, Alembic, Postgres 16, Redis. Tests run with pytest; checks are ruff, `mypy --strict` and pip-audit. |
| `web/` | React 19, Vite, TypeScript, TanStack Router (file routes: run `npx tsr generate`), TanStack Query, Tailwind v4, zustand, Dexie (data on the device). Tests: Vitest + MSW. Package manager: npm. |
| `landing/` | Static Vite site for niamind.com. Its `public/` folder holds `space-page.css` and `fonts/` for the public space pages. |
| `brand/` | Logos and brand files. |

### Deploying

- **GitHub Actions:** `backend.yaml` runs the checks and tests, then `deploy.yaml` deploys to the server with docker compose, project name `niamind`, behind Traefik. Migrations run on every deploy.
- **Vercel:** the `web` project serves app.niamind.com and the `landing` project serves niamind.com.
- **Landing rewrites:** `landing/vercel.json` sends `/spaces/:slug` and `/sitemap-spaces.xml` to the API (`/p/...`).
- **Photo storage:** Cloudflare R2, bucket `niamind`. It needs a CORS rule allowing PUT from app.niamind.com.

## How to work with Josh (rules he set)

- **Design:**
  - Keep the existing look. Move things around instead of redesigning, unless he asks.
  - No guiding or explanatory text. Use navigation, dropdowns and buttons only ("people are smart enough to figure it out").
  - Home sections stay foldable. Section titles are orange handwritten text (`nm-label`, theme-aware).
- **Secrets:** they live only in gitignored files: `backend/.env.production`, `.env`, `.env.server-command.txt` and `.env.legacy-backend`.
  - Looking at them is fine, but secrets never go into chat or into files you make.
  - Never commit or overwrite `.env` files.
- **Git and files:**
  - Josh commits and pushes himself. Don't commit or push.
  - Don't delete files. Tell him which ones are unused.
  - Nothing can be written into `.github/workflows` from here; he saves those by hand.
- **Explanations:** plain words, short, no jargon.

## How changes get to his computer (the device bridge)

1. Keep working copies in the cloud workspace and run all tests there.
2. Stage each file from the device and compare it, ignoring `\r`, with the last copy delivered.
3. Only if it hasn't changed on his side, write it back. Use `expectedMtimeMs` taken from the staging step; new files have no timestamp.
4. If the bridge is down, send a zip that mirrors the repo paths.

The device's own shell (`device_bash`) often can't start because the disk is nearly full. Don't rely on it.

## Artifacts (open these from claude.ai)

- **Niamind: what to do by hand** (doc): the setup, deploy and server checklist. https://claude.ai/artifact/7aWQYKb9ju4T1kpFAo8JcL
- **Niamind app: Home** (design canvas): https://claude.ai/artifact/8kmVGGWUiDdUUxEdvsMLCk
- **Niamind landing page** (design canvas): https://claude.ai/artifact/6WZPx9bNEXZHKkZqjthmBD
- **Niamind logo and icon** (design canvas): https://claude.ai/artifact/9tJV3WrciwxUMgUtUaNFcq
- **Niamind Paper Test** (letters, stamps, wax seal): https://claude.ai/artifact/NQcArDdyu3xo8RHmqGbRqo

## Already built (most recent first)

- **21 Dec, tidy-up (no change in behaviour):** the four biggest files were split by topic.
  - `backend/app/modules/rooms/`: `common`, `listing`, `joining`, `chat`, `hosting`, `timing`, `sweeping`. `service.py` is now just the front door the rest of the app imports from.
  - `backend/app/modules/posts/`: `common`, `reading`, `writing`, `comments`, `mine`, `sharing`, with `service.py` as the front door.
  - `web/src/data/api/mock/`: `state`, `spaces`, `posts`, `rooms`, `circle`. `mockDb.ts` puts them together.
  - `web/src/features/album/`: `AlbumGrid`, `AlbumHeader`, `AlbumShelves` and `OnThisDay` came out of `AlbumScreen.tsx`.
- **21 Dec, interests:**
  - Onboarding: "What brings you here?" (two groups of topic chips, "+ Add your own"), then "Spaces for you": "Picked for you" (shows which picks matched, in orange) and "More spaces", nothing ticked.
  - Starting or editing a space: "Topics (up to 3)" chips plus up to 3 words of your own.
  - Settings → Your interests (private). Team page → Topics: rename, hide, move between the two groups, add; and "Suggested by people", where the words people wrote are grouped (close spellings together) and merged into a topic, added as a new one, or dismissed. Merging gives the topic to everyone who wrote it, and to their spaces.
  - Migration `d2e9a4b71c05` (topics get a group; `topic_suggestions`). `GET/PUT /v1/me/interests` now returns `{topics, own}`.
- **21 Dec, pins and changes to reports:**
  - Pin notes (journal → Notes), your own posts (up to 2, first on your profile), album photos (a Pinned row at the top) and collections (first on the shelf). The album's "Just me" shelf is now "Shared" (the photos friends can see).
  - Reports: nothing comes down by itself any more; a report only hides it for the reporter. Keepers see reports about posts and comments in their space (Edit space → Reports), never who sent them and never danger ones, with Remove / Leave it up. The team page now shows who reported.
  - Home's journal is a blank page (no questions) under a "Notebook" tab. Older pages saved with a question still show it in bold.
  - Posts: the comment button goes when comments are off; "Save photo" only on posts with photos.
  - Migration `c1d8f3a26e74`. Endpoints: `PATCH /v1/me/posts/{id}` takes `pinned`; album photo and collection PATCH take `pinned`; `GET /v1/spaces/{slug}/reports`, `POST /v1/spaces/{slug}/reports/{kind}/{id}/remove|keep`.
- **21 Dec, block and report** (`app/modules/safety/`, `web/src/features/safety/`):
  - Block (⋮ on someone's post or comment, their card, a letter from them): works both ways, they aren't told. Ends a friendship, drops friend requests, cancels letters on their way, hides posts, comments, room messages and rooms they host, and drops each other from search. Settings → Blocked people has Unblock (the friendship doesn't come back).
  - Report posts, comments, room messages, letters and people: one reason (unkind, sexual, spam, someone may be in danger, something else) and an optional note. It's hidden for the reporter at once. "Someone may be in danger" shows 999 / 112 and emails the team (without what was said). 20 reports a day each.
  - The team sees all reports (team page → Reports, danger first) and who reported. Actions: Reach out (a short email from the team, wording in `safety/service.py` `reach_out_mail`, a draft for Josh), Remove, Put back / Dismiss, Suspend (asks twice; signs them out everywhere).
  - Migration `a4c7e2f19b58`. Endpoints: `PUT/DELETE /v1/people/{id}/block`, `GET /v1/me/blocked`, `POST /v1/reports`, `GET /v1/admin/reports`, `POST /v1/admin/reports/{kind}/{id}/remove|keep|suspend|reach-out`.
- **21 Dec, sharing posts and comment controls:**
  - Anyone who can see a post can share it outside Niamind (Share…, Copy link, Save image) from the share icon on the post. Others' posts always show as "From someone in <space>". Authors tick "Show my name" when sharing their own post.
  - Authors control sharing three ways: a Settings switch ("Let people share my posts outside Niamind", `profiles.posts_shareable`), a per-post "Let others share it" switch in the ⋮ menu, and Stop sharing (takes the page down whoever shared it). Private or deleted posts come down too.
  - The shared page is niamind.com/posts/<id> (`/p/posts/<id>` in `pages/router.py`), never indexed, no comments, with a Join button. It's only up after someone shares the post.
  - Its picture is drawn on the server (`pages/share_image.py`, fonts in `pages/fonts/`), 1200×630, for WhatsApp previews and Save image. A photo with no words uses the photo itself.
  - The author's post page shows "Shared outside Niamind N times" (people, never who).
  - Comments: turn off from the ⋮ or with "Comments off" when posting. What was said stays; the box becomes "Comments are off". The post's author can remove any comment on it, and people can remove their own (⋮ on the comment).
  - New: migration `8e1b5d3c7a92`; endpoints `POST /v1/posts/{id}/share`, `DELETE /v1/me/posts/{id}/share`, `DELETE /v1/comments/{id}`; `PATCH /v1/me/posts/{id}` now takes `comments_off` and `share_open` too.
  - `landing/vercel.json` passes `/posts/:id` and `/posts/:id/image.png` to the API, like space pages.
- **20–21 Dec:**
  - Search forgives spelling (pg_trgm, `app/search.py`) and shows suggestions before typing: live rooms, your spaces, the people you talk with most (`GET /v1/people/close`).
  - Topics (`app/modules/topics/`): 22 topics the team keeps, up to 3 per space, people's interests. `GET /v1/spaces/for-you`. No screens for picking them yet (to be designed first).
  - Quiet tabs (`ui/Tabs.tsx`, orange mark under the active one, no grey line) on the journal, the Home journal card, the profile and rooms.
  - Kept posts moved to the profile (You → Kept).
  - Out there: all your open spaces as tabs, a pinned yellow Find, "Spaces for you" when you're in fewer than 5, two-tap join with a "You joined X. Say hello?" toast.
  - Migrations `6e2a8c4f1b07` and `7c4d2e9a1f35`.

- **19 Dec, evening:**
  - Album: each of your photos has a ⋮ (Share/Just me, Put in a collection, Delete). It shows on hover with a mouse and always on phones.
  - Collections: tapping one (your own) opens a pop-up: its photos, See its photos, Add photos (from the album or the phone), Share/Just me, Rename, Delete (type the name). `CollectionSheet.tsx`.
  - Journal: only today's pages and sticky notes have Edit; earlier days are read-only (`isToday` in `db.ts`; the store refuses too).
  - Rooms: "More time" choice when opening a room (off by default). With "I say yes first", others only ask; hosts see "X asked for N more" with Yes / Not now. New migration `9b3e5c71d2a4`, endpoints `POST /v1/me/room/more-time/yes` and `/no`.
  - Post it on a page with a voice note opens as a Recording with the page's words as the line; the voice note is uploaded on Post, and the journal keeps its own copy.
- **Journal:**
  - The **Kept** tab holds bookmarked posts. They're stored on the server and private; the "You" menu has a "Kept posts" link.
  - Notebook pages and sticky notes have **Post it**, which opens the composer filled in with the same look (font, background, size, alignment; sticky notes keep their colour).
- **Voice notes:**
  - Post recordings upload to `POST /v1/voice`.
  - The server converts every voice note (posts and room chat) to AAC with ffmpeg, which is now in the Docker image, so it plays on every phone.
  - Journal voice notes stay on the device.
  - Remove asks first, and the note can still be played while deciding.
- **Search** (bottom bar) covers:
  - All spaces, including the ones you're in (`/v1/spaces/search`).
  - People among your friends and the people in your open spaces (`/v1/people?q=`).
  - Posts you can see (`/v1/posts/search`).
  - Live rooms, your album's words and your journal (the journal is searched on the device).
- **Posts:**
  - Tapping a post opens a full-screen page at `/posts/$id`, with comments below. Replies are folded behind "Reply · N replies", and comment hearts are private.
  - The post page has up/down arrows that step through the list you came from (`postNav.ts`).
  - Photos open in the viewer.
  - Recordings can carry photos.
  - "You're all caught up" shows only when you keep scrolling past the top or the end.
  - Your own items say "You".
- **Spaces:**
  - Whoever starts a space, team members included, joins it and becomes its keeper. Keepers can add or remove keepers in the Edit sheet; the starter can't be removed.
  - Leaving asks first. The leaver's posts are hidden, not deleted, and come back if they rejoin. Their comments stay, signed "Someone who left".
  - Deleting a space or a collection means typing its name.
  - Spaces started by non-team members stay forming until the minimum number of members join; team spaces open at once.
- **Public space pages:**
  - niamind.com/spaces/<slug> is server-rendered HTML (`backend/app/modules/pages/router.py`), with SEO and link-preview tags and a Join button.
  - The Join button goes to app.niamind.com/join/<slug>, which signs you up if needed and lands you on the space. Joins that came from the page are counted (`joined_via`) and shown on the team page.
  - Each space has a Share button.
  - The page's styles and fonts load from the same site it's shown on.
- **Rooms:** when time runs out or the host closes the room, everyone sees the same countdown (`closes_at`), then "This room has ended", and the room bar goes. During the last 10 minutes anyone inside can add time, never more than 2 hours from now.
- **Profile:**
  - Posts is the first tab, then Album.
  - Edit (bio and link) sits on the far right of the tab row.
  - You can delete photos and collections from your profile.
- **Album:**
  - Friends only. Photos are private by default. Whole collections can be shared.
  - Press and hold a photo for quick options.
  - Limits are set on the team page (`app_limits`): 20 uploads a day and 500 per album. Josh chose to keep these as they are.
- **Shell:** a flat bottom bar (Home, Search, +, Out there, Circle), a slim room bar above it, and pop-ups pinned to the visible screen height (to fix the iPhone 8 toolbar problem; not yet confirmed on a real iPhone).
- **Other:**
  - App 404 page.
  - `python -m app.cli email-test you@example.com` sends one of each email and reports what worked.
  - Letters can no longer be sent back.
  - Posts accept every mood the app offers.

## Still to do

Nothing from the last list. Done on 19 Dec 2026 (see "Already built").

## Waiting on Josh / to confirm

- Run the email test on the server after deploying:
  `docker compose -p niamind -f docker-compose.yml -f deploy/docker-compose.vps.yml run --rm api python -m app.cli email-test joshuamjv22@gmail.com`
  The server settings use `contact@niamind.com` through `smtp.niamind.com:587`. The mailbox password is weak and should be changed in the mailbox and in `.env.production`.
- Check pop-ups on his iPhone 8 after the web app redeploys (close the tab fully first).
- Check that the public space pages are styled after the API redeploys (for example https://niamind.com/spaces/niamind-testers).
- Unused files he can delete: `web/src/features/feed/CommentsSheet.tsx`, `web/src/features/home/JournalWidget.tsx`.
- Deploy order: the API first (migrations `6e2a8c4f1b07`, `7c4d2e9a1f35`, `8e1b5d3c7a92`, `a4c7e2f19b58`, `c1d8f3a26e74`, `d2e9a4b71c05` run on deploy), then the web app, then the landing site (for the `/posts/` rewrites).
- After deploying, share a post to WhatsApp and check the preview picture.
- Read and adjust the "Reach out" email wording (`backend/app/modules/safety/service.py`, `reach_out_mail`).

## Pitching notes (from the conversation)

- One core pitch: "a place for your people to support each other, not just watch you". Only the example changes per audience (tattoo studio clients, NGOs, churches, gyms).
- Don't lead with SEO. The public space page's value is "your community's own page, easy to share and easy to find".
