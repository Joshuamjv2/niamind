# Niamind

Less audience. More people. Small spaces, rooms you can drop into, and letters that arrive with the post.

| Folder | What it is | Runs on |
| --- | --- | --- |
| `landing/` | The public website: landing page, FAQ, privacy policy, terms | Vercel (Root Directory: `landing`) |
| `web/` | The web app (React, Vite, TypeScript) | Static host, once the API is live |
| `backend/` | The API (FastAPI, PostgreSQL, Redis) | To be decided (FastAPI Cloud is linked in `backend/.fastapicloud`) |
| `brand/` | Logo and icon files for the app, the site and documents | |

Each folder has its own README with setup steps.

## Quick start

```bash
# website
cd landing && pnpm install && pnpm dev      # http://localhost:5174

# web app (talks to the API at http://localhost:8000)
cd web && pnpm install && pnpm dev          # http://localhost:5173

# API
cd backend && python -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
alembic upgrade head && python -m app.cli seed
uvicorn app.main:app --reload               # http://localhost:8000
```

## CI

- `.github/workflows/backend.yaml`: lint, types, migrations and tests for `backend/`, and a Docker image from `main`.
- `.github/workflows/code-quality.yaml`: types, tests and build for `web/` and `landing/`.

Contact: info@niamind.com
