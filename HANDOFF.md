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
- Unused file he can delete: `web/src/features/feed/CommentsSheet.tsx`.

## Pitching notes (from the conversation)

- One core pitch: "a place for your people to support each other, not just watch you". Only the example changes per audience (tattoo studio clients, NGOs, churches, gyms).
- Don't lead with SEO. The public space page's value is "your community's own page, easy to share and easy to find".
