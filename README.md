# Niamind

Less audience. More people. Small spaces, rooms you can drop into, and letters that arrive with the post.

| Folder | What it is | Runs on |
| --- | --- | --- |
| `landing/` | The public website: landing page, FAQ, privacy policy, terms | Vercel (Root Directory: `landing`) |
| `web/` | The web app (React, Vite, TypeScript) | Vercel (Root Directory: `web`), at app.niamind.com |
| `backend/` | The API (FastAPI, PostgreSQL, Redis) | A VPS with Docker, at api.niamind.com (see `backend/deploy/README.md`) |
| `brand/` | Logo and icon files for the app, the site and documents | |

Each folder has its own README with setup steps. How we work on it: [CONTRIBUTING.md](CONTRIBUTING.md).

## Quick start

```bash
# website
cd landing && npm ci && npm run dev      # http://localhost:5174

# web app (talks to the API at http://localhost:8000)
cd web && npm ci && npm run dev          # http://localhost:5173

# API
cd backend && python -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
alembic upgrade head && python -m app.cli seed
uvicorn app.main:app --reload               # http://localhost:8000
```

## CI

- `.github/workflows/backend.yaml`: lint, types, migrations and tests for `backend/`, and a Docker image from `main`.
- `.github/workflows/deploy.yaml`: puts the API on the server after the backend checks pass.
- `.github/workflows/code-quality.yaml`: types, tests and build for `web/` and `landing/`.

Contact: info@niamind.com
