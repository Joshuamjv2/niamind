# Working on Niamind

One repo, three parts: `backend/` (the API), `web/` (the app) and `landing/` (the website). Each has a README with
how to run it.

## Before you push

| In | Run | What it does |
|---|---|---|
| `web/` | `npm run format` | lays the code out the same way everywhere (Prettier) |
| `web/` | `npm test` | looks for common mistakes (oxlint), then runs the tests |
| `web/` | `npm run typecheck` | types |
| `backend/` | `ruff check --fix . && ruff format .` | mistakes and layout |
| `backend/` | `mypy app tests` | types |
| `backend/` | `pytest` | tests (needs Postgres with a `niamind_test` database) |

A push to `main` runs all of it again, then puts the API on the server. Vercel puts up `web/` and `landing/`. When a
change needs both, the API has to go first.

## How the code is laid out

- **`backend/app/modules/<topic>/`**: `models.py` (tables), `service.py` (what happens), `router.py` (addresses),
  `schemas.py` (what goes in and out). Tests are in `backend/tests/api/test_<topic>.py`.
- **`web/src/features/<topic>/`**: the screens and pieces for one topic, with their tests beside them.
  - `src/ui/`: buttons, sheets and other shared pieces. Use these before making a new one.
  - `src/data/api/`: the only place that talks to the server. `contract.ts` is the list of calls, `http.ts` the real
    ones, `mock/` a pretend server for tests.
  - `src/data/journal/`: the journal while the app is open (`book.ts`) and keeping it in the account (`keeper.ts`).
  - `src/data/device/`: finding journals from when they were kept on the phone, so they can move.
  - `src/routes/`: one small file per address.

## Rules worth keeping

- **A new table or column** needs a migration: `alembic revision --autogenerate -m "what changed"`. Read it before you
  commit it. Never edit one that is already on the server.
- **Anything new the team can do** calls `teamlog.note(...)`, so it shows under "What the team did".
- **To let someone do something as the team**, check `user.acts_as_staff`, not `is_staff`: it also checks two-step
  sign-in.
- **Error messages and logs** never hold what someone wrote, or their email.
- **The journal** is sealed in the database with a key made from `SECRET_KEY`. Never show it on the Team page, in logs or
  in emails, and never read one.
- **Counts** of members, likes and followers are not shown. The writer of a post sees its likes.
- **Words in the app** are short and plain, with no instructions unless there is no other way.
- **Secrets** live only in `.env` files, which git ignores.
- **Two files must not differ only by capital letters**: Windows treats them as one.
