# Niamind web (frontend)

React 19 + Vite + TypeScript + Tailwind v4 + TanStack Router/Query + Zustand + Dexie.
Talks to the FastAPI backend (`niamind-api`) for sign-in, accounts, spaces and photos.
Feed, circle and letters still use sample data (`src/data/api/mockDb.ts`) until those backend services exist.

## Run it with the backend

    # 1. backend (in niamind-api): see its README, then
    uvicorn app.main:app --reload          # http://localhost:8000

    # 2. frontend
    npm install
    cp .env.example .env.local             # VITE_API_URL=http://localhost:8000
    npm run dev                            # http://localhost:5173

The backend's `CORS_ORIGINS` must include `http://localhost:5173` (it does in its `.env.example`).
Sign up, check `/kit` for the photo upload demo, and open Settings (the person icon, top right).

No backend? Set `VITE_USE_MOCKS=true`: sign-in is skipped and everything uses sample data.

## Commands

    npm test           # 204 tests: API client, token refresh, sign-in state, screens, photos
    npm run typecheck
    npm run build      # route tree + typecheck + production build

## How sign-in works here

- **Access token in memory only** (`src/data/http/session.ts`), never localStorage. The long-lived part is an
  httpOnly cookie that scripts cannot read. After a page reload the app asks the server for a fresh token
  (`features/auth/store.ts`, `bootstrap`).
- **Automatic refresh** (`src/data/http/`):
  - ahead of time: a timer refreshes about a minute before expiry (`keepalive.ts`), and again when the tab is
    shown or the phone comes back online;
  - on demand: a call that finds the token expired refreshes first; a 401 refreshes once and retries once;
  - **single flight**: ten calls at once cause one refresh;
  - **across tabs**: Web Locks make one tab refresh at a time (the refresh token rotates on every use, and two tabs
    using the same old one would look like theft), and tabs share new tokens and sign-outs over a BroadcastChannel;
  - being offline never signs anyone out; only the server saying "no" does.
- **Guards**: everything under `routes/_app` needs a signed-in person; signed-out visitors go to
  `/auth/login?next=...` and come back afterwards (`next` must be a path inside the app, `lib/safeNext.ts`).
  Server unreachable at start shows "We can't reach Niamind" with a retry instead of a false sign-out.
- **Screens**: sign in, sign up (live handle check), forgot password (code), Continue with Google/Apple
  (buttons appear only for providers the server has set up; `/auth/callback`, `/auth/finish`), and Settings
  (confirm email, connect/disconnect Google/Apple, change password, sign out here/everywhere).
- **Bot check**: set `VITE_TURNSTILE_SITE_KEY` (and `TURNSTILE_SECRET_KEY` on the API) to enable Cloudflare Turnstile.
- Error codes from the API are turned into kind sentences in `features/auth/messages.ts`.

## Photos

`features/media/`: `Photo` (srcset so phones fetch the smallest sharp copy, space reserved so nothing jumps, soft
colour then fade-in, lazy), `PhotoPicker` + `useUploadPhoto` (shrinks the photo on the phone first, uploads straight
to storage with progress and retries, then waits for the server to finish). Photo URLs are public but unguessable.
Video is not supported yet (the API answers `video_not_supported`).

## Security practice

- Commit `package-lock.json`, and install with `npm ci` in CI and on Vercel, so every build gets exactly the tested
  versions. When updating packages, skip releases younger than 3 days (most poisoned releases are pulled within hours):
  `npm install --before=$(date -d '3 days ago' +%F)`. On Windows PowerShell, use
  `--before=$((Get-Date).AddDays(-3).ToString('yyyy-MM-dd'))`.
- `deploy/security-headers.md`: Content-Security-Policy and friends, with a Traefik example. Tested: the whole app
  (sign-up, reload, photo upload, sign-out) runs under that policy.
- CI (`.github/workflows/ci.yml`): typecheck, tests, build, `npm audit`. Later: pin Actions to commit hashes.

## Routes

`/` home, `/out-there` feed (`?space=`), `/circle`, `/letters/:id`, `/letters/new?to=`, `/settings`, `/kit` (component
gallery incl. photo upload), `/auth/login`, `/auth/signup`, `/auth/forgot`, `/auth/callback`, `/auth/finish`, `/auth/offline`.

Paper and handwriting components live in `src/paper/` and are reusable anywhere:
`Paper`, `Handwriting`, `RuledText`, `Stamp`, `Postmark`, `WaxSeal`, `Signature`, `SignaturePad`, `Scrap`.
UI pieces: `src/ui/` (Button, Field, PasswordField, Check, Sheet, Chip, ...).

Sample photos in `public/sample/` are stand-ins and are not licensed for release.
