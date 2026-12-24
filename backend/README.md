# Niamind API

FastAPI, async SQLAlchemy 2.0, PostgreSQL (asyncpg), Alembic, Redis. Python 3.13.

Everything the app does goes through here: accounts, spaces, posts, rooms, letters, the team's tools and the public
pages. The full list of addresses is at `/docs` when it runs locally.

## Run it

**On your machine** (needs Postgres and Redis running; the defaults in `.env.example` match a local setup):

    make install                 # .venv + pinned dependencies
    cp .env.example .env         # then edit SECRET_KEY
    make migrate seed            # create tables, insert the spaces and the porch
    python -m app.cli demo       # optional: 12 sample people with posts, rooms, friends and letters
    make run                     # http://localhost:8000/docs

**On Windows (PowerShell)**: `make` is not installed by default, so run what it wraps. Start Postgres and
Redis first (Docker Desktop is the easy way, and these match the defaults in `.env.example`):

    docker run -d --name niamind-pg -p 127.0.0.1:5432:5432 -e POSTGRES_USER=niamind -e POSTGRES_PASSWORD=niamind -e POSTGRES_DB=niamind postgres:16-alpine
    docker run -d --name niamind-redis -p 127.0.0.1:6379:6379 redis:7-alpine
    docker exec niamind-pg createdb -U niamind niamind_test

Then, in the `backend` folder:

    python -m venv .venv
    .\.venv\Scripts\Activate.ps1          # if blocked: Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
    pip install -r requirements-dev.txt
    pip install -e . --no-deps
    copy .env.example .env                # then edit SECRET_KEY
    alembic upgrade head
    python -m app.cli seed
    python -m app.cli demo --with yourhandle   # optional sample community (after you sign up once)
    uvicorn app.main:app --reload         # http://localhost:8000/docs
    pytest                                # needs a `niamind_test` database

**With Docker, everything local** (throwaway Postgres, reload on save):

    cp .env.example .env
    make dev

**With Docker, database on your VPS** (production-shaped):

    cp .env.example .env         # set DATABASE_URL (postgresql+asyncpg://user:pass@VPS_HOST:5432/niamind),
                                 # SECRET_KEY, REDIS_PASSWORD, COOKIE_SECURE=true, APP_ENV=production
    make up                      # builds, runs migrations once, then starts api + redis

Postgres over the internet should use TLS: add `?ssl=require` to `DATABASE_URL`, and firewall port 5432 to the
API host only. Create two roles when you can: one for migrations (may alter schema), one for the running app.

## What exists

| Method and path | What it does |
|---|---|
| `POST /v1/auth/signup` | email, password, handle, `adult_18: true` → account + access token + refresh cookie |
| `POST /v1/auth/login` | email + password |
| `POST /v1/auth/refresh` | rotate the refresh cookie, get a new access token |
| `POST /v1/auth/logout` / `logout-all` | end this session / every session |
| `POST /v1/auth/password/change` | needs the current password; signs out other devices |
| `POST /v1/auth/password/forgot` → `reset` | 6-digit emailed code, then new password |
| `POST /v1/auth/email/send-code` → `verify` | confirm the email address |
| `GET /v1/auth/oauth/providers` | which "Continue with ..." buttons to show (Google, Apple) |
| `GET /v1/auth/oauth/{provider}/start` | the button's link: sends the browser to Google/Apple |
| `GET/POST /v1/auth/oauth/{provider}/callback` | where the provider sends them back; then redirects to the web app |
| `GET /v1/auth/oauth/pending`, `POST /v1/auth/oauth/complete` | new people: finish with a handle + 18+ confirmation |
| `POST /v1/auth/oauth/{provider}/link` | from Settings, signed in: add Google/Apple to this account |
| `GET /v1/me/identities`, `DELETE /v1/me/identities/{provider}` | linked accounts; unlink (never the last way in) |
| `GET /v1/handles/check?h=` | is this handle free |
| `GET /v1/me`, `PATCH /v1/me/profile` | your account and profile (bio ≤ 80, about ≤ 300, drawn avatar) |
| `GET /v1/spaces?joined=true` | the open spaces you are in (`joined=false`: all open spaces). No member counts |
| `GET /v1/spaces/discover?q=` | spaces you could join, plus yours that aren't open yet (`waiting`, or `declined` with `no`) |
| `POST /v1/spaces` | start a space: it is `waiting` until the team approves it (they can turn that off) |
| `POST /v1/spaces/{slug}/send-again` | after a no: changed, and back to the team |
| `POST /v1/admin/spaces/{slug}/approve` · `/say-no` · `GET`/`PUT /v1/admin/approving` | the team's answer · whether new spaces wait at all |
| `GET /v1/journal` · `GET`/`PUT /v1/journal/entries` · `PUT`/`GET /v1/journal/recordings/{id}` | your journal: is it locked, what's in it, voice notes |
| `POST /v1/admin/spaces/{slug}/name/approve` (or `/say-no`) | the team answers a new name for an open space (`{name}` is the one they saw). Until then `title` stays and `new_title` shows only to those who can edit |
| `POST`/`DELETE /v1/spaces/{slug}/ask` | ask to join a private space (`{words}`), or take it back |
| `POST /v1/spaces/{slug}/asks` | its keepers answer: `{people: [...], yes}` |
| `POST /v1/rooms/enter` | give a private room's six-digit code: the room you can now join. `wrong_code`, 10 wrong tries an hour |
| `POST /v1/me/room/code` | hosts: a new code; the old one and its links stop working |
| `GET /v1/admin/people?show=&after=&q=` | everyone, newest first, 40 at a time |
| `PUT /v1/spaces/{slug}/shown` | let your friends see you're in it, or not (off to start with) |
| `POST /v1/auth/email/correct` | a mistyped address, before it's confirmed. Posting, commenting, rooms, letters and friend requests need a confirmed email (`confirm_email`) |
| `PUT`/`DELETE /v1/journal/lock` · `POST /open` · `/forgot` | the lock you put on it; `open` gives a key sent back as `X-Journal-Key` |
| `POST /v1/spaces/{slug}/join` · `/leave` | join and leave an open space. Soft cap of 12 open spaces |
| `GET /v1/feed?space=&muted=` | newest posts from your open spaces (or one), with your private `liked` and a `comment_count` |
| `POST /v1/posts` · `GET /v1/posts/{id}` | words (styled), a list, or a recording (`voice.ref`: `device:` stays on the phone) |
| `PUT` / `DELETE /v1/posts/{id}/heart` | a private heart: nobody sees totals; the author sees who |
| `GET` / `POST /v1/posts/{id}/comments` | comments, and replies one level deep (`parent`) |
| `GET /v1/me/posts` · `POST /v1/me/posts/{id}/seen` | your posts with who liked them and new activity (only you get this) |
| `PATCH` / `DELETE /v1/me/posts/{id}` | make private or public, or remove |
| `GET /v1/rooms` · `POST /v1/rooms` | the porch plus rooms in your spaces · open one for 2 to 30 people (you host). Polled for now |
| `GET /v1/rooms/{id}` · `POST /v1/rooms/{id}/join` | chat from when you came in, pins, shared notes · come in listening (one room at a time) |
| `POST /v1/rooms/{id}/line` · `/going` | wait for a place in a full room · say you will come to one that starts later |
| `GET` / `PATCH /v1/me/room` · `POST /v1/me/room/leave` · `/speak` · `/close` | where you are, size (host), leave, step forward, close (host) |
| `POST /v1/me/room/messages` · `/notes` · `…/messages/{id}/pin` · `/suggest-pin` | write, share a note, pin (host) or ask for a pin |
| `POST /v1/me/room/voice?secs=` | a voice note: the recording itself as the body (webm, ogg, mp4, mpeg, aac; up to a minute). Everyone in the room can play it; it is deleted with the room's chat |
| `GET /v1/circle` · `GET /v1/people/{id}` | friends, requests and who you asked · someone you share a space with |
| `POST /v1/circle/requests` · `…/{id}/accept` · `DELETE …/{id}` | ask (needs a shared space), accept, or quietly decline |
| `GET` / `POST /v1/letters` · `GET /v1/letters/{id}` | letters between friends; one stamp each; they arrive at the next post |
| `POST /v1/letters/{id}/opened` · `/return` · `GET /v1/me/stamps` | opened, send back unread, stamps left this week (10, fresh on Monday) |
| `GET /v1/media/limits` | what photo uploads allow (types, size, daily cap, photos per post) |
| `POST /v1/media/uploads` | ask to upload a photo: returns a short-lived signed address to `PUT` the bytes to |
| `POST /v1/media/{id}/complete` | confirm the upload (optional `alt_text`); processing starts |
| `GET /v1/media/{id}` | status `pending/processing/ready/failed`, sizes and addresses once ready (owner only) |
| `DELETE /v1/media/{id}` | remove a photo (not while it is in a post) |
| `GET /healthz`, `/readyz` | liveness, and database + Redis readiness |

Errors always look like `{"error": {"code", "message", "details"}}`. Clients key off `code`.

## How auth works

- **Passwords:** argon2id (64 MiB, 3 passes; tune to about 150 ms on the real server), minimum 10 characters, a
  small common-password list, no email or handle inside the password. Hashing runs in a thread so it never blocks the event loop.
- **Access token:** JWT, 15 minutes, held in memory by the frontend (never `localStorage`). `Authorization: Bearer ...`.
- **Refresh token:** random 256 bits, stored only as a SHA-256 hash, sent as an `httpOnly` cookie scoped to `/v1/auth`.
  It rotates on every use. If a token that was already replaced is used again, the whole family is revoked (theft detection).
- **Sign out everywhere / password change / reset:** bumps `users.token_version`, so access tokens already issued stop working at once.
- **Login:** the same answer for a wrong password and an unknown email, and the same timing. After 5 failures for an
  email from one IP, sign-in is blocked for 15 minutes (Redis). Sign-up, codes and handle checks are rate-limited too.
- **Codes:** 6 digits, HMAC-hashed with the server secret, 10 minutes, 5 tries, one live code per email and purpose.
- Frontend: call the API with `credentials: "include"`, keep `access_token` in a variable, and on a 401 call `POST /v1/auth/refresh` once.

## Sign in with Google and Apple

One button, "Continue with Google", for both signing in and signing up. The API does the whole OAuth
dance (authorization code + PKCE, state, nonce, signature-checked ID token), so the web app never touches a
provider token and no token ever appears in a URL.

    button  ->  GET /v1/auth/oauth/google/start   (API redirects to Google)
    Google  ->  GET /v1/auth/oauth/google/callback  (API checks everything, sets the refresh cookie)
    API     ->  302 to  {FRONTEND_URL}/auth/callback?status=ok | signup | linked | error&code=...

The web app's `/auth/callback` page reads `status`:
`ok` -> `POST /v1/auth/refresh` to get an access token, then go to `return_to` or home.
`signup` -> `GET /v1/auth/oauth/pending` (prefill the email), show handle + "I am 18 or older", `POST /v1/auth/oauth/complete`.
`linked` -> back to Settings. `error` -> show a gentle message for `code` (`oauth_denied`, `oauth_email_unverified`,
`oauth_conflict`, `oauth_state`, `oauth_failed`).

**Who is who.** A person is (provider, `sub`), never the email. Email is only used to find an existing account,
and only when the provider says it is verified.

| Situation | What happens |
|---|---|
| Known Google account | signed in |
| New, no account with that email | nothing is created yet; they choose a handle and confirm 18+, then the account is made (email already verified, no password) |
| Same email as an account whose email was **verified** | linked, signed in, and a "Google was added" email is sent |
| Same email as an account whose email was **never verified** | linked, but that account's password is removed and its sessions end (someone may have pre-registered the address; the real owner takes over and can set a new password with "Forgot password") |
| Provider email missing or unverified | refused (`oauth_email_unverified`); nothing is linked or created |
| A different Google account, same email, already linked | refused (`oauth_conflict`) |
| Signed in, adding Google from Settings | linked whatever the emails say |

Google-only accounts have no password. "Forgot password" creates one; "change password" tells them so.
You cannot unlink your last way to sign in.

Setup: create a Web OAuth client in Google Cloud (redirect URI `PUBLIC_API_URL/v1/auth/oauth/google/callback`) and
put `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` in `.env`. Apple (Services ID, key, team ID) works the same way
and needs an `https` return URL. Apple is tested against a fake Apple only. Native iOS/Android apps need the
providers' native SDKs plus an endpoint that accepts an ID token, because Google refuses OAuth inside embedded web views.

## Photos

Only post photos are uploaded (avatars are drawn). Video is reserved: `media.kind` accepts `video`, but the
API answers `422 video_not_supported`; see "Adding video later" below.

1. `POST /v1/media/uploads` checks type (JPEG, PNG, WebP, HEIC), size (default 10 MB), a daily cap (20) and a
   cap on unfinished uploads, then returns a signed `PUT` address. With S3/R2 the bytes go **straight from the
   browser to the private bucket**; the signature pins the exact size and type.
2. `POST /v1/media/{id}/complete` checks the file arrived with the declared size and starts processing.
3. Processing (`app/modules/media/processing.py`) decodes the picture for real, refuses anything that is not one
   (SVG, GIF, HTML, huge pixel counts), applies the phone's rotation, **drops all metadata including GPS
   location**, and writes WebP copies at 320 / 800 / 1600 px wide plus an average colour for a placeholder.
   The raw file is then deleted.
4. Processed copies live at `photos/<random token>/<width>.webp` in the public bucket: public but unguessable, cached forever
   by the CDN. They are removed when the photo is deleted. (Photos in a private post are as private as their
   link; signed links can replace this later without changing the API shape.)

`MEDIA_STORAGE=local` (default in development) keeps files in `.media/` and serves them from this API, so no
cloud account is needed to try it. Production needs `s3` (Cloudflare R2: two buckets, `incoming` private and
`public` bound to your image domain, e.g. `img.example.com`; set bucket CORS to allow `PUT` from your web origin).
Processing runs right after `complete` in the API (one photo at a time; `MEDIA_PROCESSING_CONCURRENCY`).
If that fails or the server restarts, the **worker** retries (3 attempts), and also removes abandoned uploads
(1 h), unused ready photos (24 h) and failed ones.

When the team or a keeper takes a post down, its photos and recording move at once to `removed/` in the private
bucket, so their addresses stop opening. They move back if it is put back, and are deleted after 30 days
(`posts/files.py`; the worker retries). So never add a rule in Cloudflare that empties `niamind-incoming`. The key
the server uses must be able to read, write and delete in both buckets.

For the posts module: call `media.service.attach(db, user_id, [ids])` when a post is created (checks owner,
ready, unused, max 4) and `media.service.purge(...)` when a post is deleted. Account deletion must call
`purge_user_media`, because database cascades cannot delete files.

### Adding video later
The table, API shape and error code exist. To turn it on: accept `video/mp4` and `video/quicktime` in
`request_upload`, hand the file to Cloudflare Stream (encoding, adaptive bitrate, delivery; Cloudflare's CDN rules
do not allow video on the free plan), store its id in a new column, and add a poster-frame photo. Keep clips
short and capped, and never autoplay.

## Protection against abuse

- **Real visitor address** (`app/net.py`): X-Forwarded-For is believed only from `TRUSTED_PROXY_CIDRS` (your proxy),
  read from the right; with `BEHIND_CLOUDFLARE=true`, `CF-Connecting-IP` is believed only when the connection really
  came from a Cloudflare address. Also lock the VPS firewall to Cloudflare's ranges so nobody can skip it.
- **Limits**: per address on the whole API (`API_REQUESTS_PER_MINUTE`), on sign-in (per email+address, per
  address, and per email from anywhere), sign-up, codes, photo uploads. Redis fixed windows; fail-open by default.
- **Password hashing** runs at most `ARGON2_CONCURRENCY` at a time, so a burst of sign-ins cannot exhaust memory.
- **Cloudflare Turnstile** (`TURNSTILE_SECRET_KEY`): on signing up only, with email or Google.
  The web app sends `turnstile_token`. Off until the key is set; if Cloudflare is unreachable, people are let through.
- **Leaked passwords** (`CHECK_BREACHED_PASSWORDS=true`): Have I Been Pwned range lookup; only 5 characters of
  a hash leave the server. Throw-away email domains are refused (`BLOCK_DISPOSABLE_EMAILS`; the built-in list is short).
- **Alert email** when a password is changed or reset. (A "new device signed in" email is not built yet.)

## Sample people (local only)

`python -m app.cli demo` adds 12 people across the spaces, about 30 posts with hearts and comments, friendships, two
rooms that are on right now (plus one later tonight), and a few people on the porch. Every one of them can sign in
with the password `slow and steady 2026` (emails like `amara_n@demo.niamind.app`), so you can see both sides.
`--with yourhandle` also gives your own account three friends, a friend request and a letter waiting.
Safe to run again. It refuses when `APP_ENV=production`.

To try letters without waiting for the post, set `LETTERS_DELIVER_NOW=true` in `.env` (never in production).

## When something breaks

Every error in the log is also counted in the `problems` table (`app/modules/problems`), and so are crashes the app
reports itself. The worker emails the team about new ones, then once an hour at most while they carry on; the Team
page lists them. Error messages that could quote what someone wrote are left out. If the server, the database or the
worker is down there is nobody to send that email, so have something outside watch `/readyz` (it answers 503 when
the database or Redis is down).

`app/modules/teamlog` keeps what the team did for a year. Anything new the team can do should call `teamlog.note`.

## The worker

`python -m app.cli worker` (the `worker` service in compose) runs every `WORKER_INTERVAL_SECONDS` (300): deletes
long-expired sessions and codes, sweeps photos, and deletes closed or empty rooms (and the porch's old chat). `python -m app.cli sweep` does one round (cron).

## Where this differs from the spec (on purpose, for now)

1. Sign-up creates the account immediately (the spec verifies the email first). A duplicate email therefore returns
   `409 email_taken`, which reveals that an account exists. The planned fix is the spec's verify-first flow.
2. Access tokens use HS256 with `SECRET_KEY`. The spec wants an asymmetric key so the WebSocket process can verify
   without being able to sign. Only `app/security/tokens.py` changes when we move.
3. Account status is read from the database on every request (one primary-key lookup). The spec's Redis cache comes later.
4. Two browser tabs refreshing at the same instant can look like token reuse and sign the person out. If that shows
   up in practice, add a short grace window in `service.refresh`.

## Layout

    app/
      main.py  config.py  db.py  redis.py  errors.py  mailer.py  ids.py  cli.py  net.py  maintenance.py
      security/        passwords.py  tokens.py  ratelimit.py  api_limit.py  turnstile.py  breach.py  disposable.py  oidc.py
      modules/
        accounts/      models  schemas  deps  service  router      (auth, me, profile)
        spaces/        models  schemas  service  router  seed   (membership; approving.py: new spaces wait for the team)
        posts/         models  schemas  service  router        (posts, private hearts, comments)
        rooms/         models  schemas  service  router  seed   (live rooms, the porch)
        circle/        models  schemas  service  router        (friends, letters, stamps)
        media/         models  schemas  storage  processing  service  router   (photos)
        health/        router
      models_registry.py   every model module is imported here so Alembic sees it
    alembic/           async env, migrations named date_rev_slug
    tests/             unit/ (no database)  api/ (real Postgres, fake Redis, real migrations)

To add a module: create `app/modules/<name>/` with `models.py`, `schemas.py`, `service.py`, `router.py`; import its
models in `models_registry.py`; include its router in `main.py`; run `make revision m="..."` and **read the generated migration**.

## Tests and CI

    make check        # ruff, mypy --strict, pytest (needs Postgres: TEST_DATABASE_URL, default niamind_test on localhost)

The test run builds its schema with the real migrations. `.github/workflows/ci.yml` runs lint, type check, the
migration checks from the spec (upgrade on empty DB, `alembic check`, one head, downgrade round-trip, idempotent seed),
the tests with a 85% coverage floor, and a Docker build (pushed to GHCR only from `main`). The deploy job is a commented placeholder.

## Email

`EMAIL_BACKEND=console` prints messages to the API log (that is where you will find sign-up codes in development).
Set `EMAIL_BACKEND=smtp` and the `SMTP_*` values to send for real.
