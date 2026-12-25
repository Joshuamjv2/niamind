# Deploying Niamind next to another app on a VPS with Traefik

Niamind runs as its own Docker Compose project, `niamind`. It includes the API, a small worker, Redis and its own
PostgreSQL. **It opens no ports on the server**, so it can't clash with your other app's ports. That
includes Redis and PostgreSQL, which stay on Niamind's private Docker network. The API joins the Traefik
network only so Traefik can send `api.niamind.com` to it. Your other containers, networks and databases
are left alone.

Deploys are automatic. Every push to `main` that passes the backend checks is copied to the server and
started by `.github/workflows/deploy.yaml`, and you can also run it by hand from Actions → deploy.

## 1. Prepare the server (once)

Log in to the VPS as the user in the `VPS_USER` secret:


```bash
# the deploy key: put the PUBLIC half of VPS_SSH_KEY here
echo "ssh-ed25519 AAAA... github-deploy" >> ~/.ssh/authorized_keys

# docker without sudo, and rsync for copying the code
sudo usermod -aG docker $USER          # log out and back in afterwards
sudo apt-get install -y rsync
```

Optional but recommended: add a repository secret `VPS_KNOWN_HOSTS` containing the output of
`ssh-keyscan -H <your server>` (run that on your own computer). The runner then checks it's really your server.
If the server's SSH isn't on port 22, add `VPS_PORT`.

## 2. Find your Traefik settings (once)

You can usually skip this: with `TRAEFIK_NETWORK=auto` in `.env` (the default), each deploy reads the
network, entrypoint and certificate resolver from the app Traefik already serves, prints them in the deploy
log, and saves them in `.env` in place of `auto`. Set them by hand only if that guess is wrong.

```bash
docker ps --format '{{.Names}}\t{{.Image}}'          # find Traefik and your current API
docker network ls                                     # Traefik's network: often "web", "proxy" or "traefik"
docker inspect <your-current-api-container> --format '{{json .Config.Labels}}' | tr ',' '\n' | grep traefik
```

| Look for in those labels | Example | Goes in `.env` as |
| --- | --- | --- |
| `traefik.docker.network=...` (or the network both share) | `web` | `TRAEFIK_NETWORK` |
| `...routers.<name>.entrypoints=...` | `websecure` | `TRAEFIK_ENTRYPOINT` |
| `...routers.<name>.tls.certresolver=...` | `letsencrypt` | `TRAEFIK_CERTRESOLVER` |

Also run `docker compose ls`. If something is already called `niamind`, change `PROJECT` at the top of
`deploy.yaml`.

## 3. First deploy, and the settings

1. Run the workflow once (Actions → deploy → Run workflow). It copies the code to `~/niamind-api`, then
   stops with "`.env` is missing". That's expected.
2. On the server:
   ```bash
   cd ~/niamind-api
   cp deploy/vps.env.example .env
   nano .env      # fill in every change-me; make secrets with: openssl rand -base64 48
   ```
3. Run the workflow again. It builds, runs the migrations, starts everything and waits until the API is healthy.
4. Add the starting spaces and the porch. Do this once; it's safe to repeat:
   ```bash
   cd ~/niamind-api
   docker compose -p niamind -f docker-compose.yml -f deploy/docker-compose.vps.yml run --rm api python -m app.cli seed
   ```
5. Put yourself on the Niamind team (after signing up in the app with that email). Settings then shows
   **Open the team page**, where you add or remove other team members, start spaces that open at once,
   add photos, put people in charge and delete any space. This command is only needed for the first
   team member, or to get back in if nobody on the team can sign in.
   ```bash
   docker compose -p niamind -f docker-compose.yml -f deploy/docker-compose.vps.yml run --rm api python -m app.cli staff you@example.com
   ```
   Add `--remove` to take it away again.

`.env` stays on the server and is never overwritten by a deploy.

## 4. DNS

At whoever manages `niamind.com`'s DNS, add an `A` record: `api` → the VPS's IP address. Traefik gets the
certificate as it does for your other app. Leave `BEHIND_CLOUDFLARE=false`; it's only for domains proxied
through Cloudflare (orange cloud).

## 5. Photos on Cloudflare R2

Photos are uploaded straight from the person's browser to R2. The API then checks each one, strips
location and camera data, makes three sizes in WebP and publishes only those.

1. **R2 → Create bucket** twice: `niamind-incoming` (private, leave public access off) and `niamind-media`.
2. **Give `niamind-media` a public address:** go to Settings → Public Development URL → Enable. That gives you
   `https://pub-….r2.dev`, which goes in `MEDIA_PUBLIC_BASE_URL`. (A custom domain like `media.niamind.com`
   needs the domain's DNS on Cloudflare. You can switch later by changing that one setting: photo addresses
   aren't stored, so old photos follow.)
3. **niamind-incoming → Settings → CORS policy → Add:** paste `deploy/r2-cors.json`. Without this,
   browsers can't upload.
4. **R2 → Manage API tokens → Create API token:** Object Read & Write, limited to those two buckets.
   Copy the Access Key ID and Secret Access Key.
5. In `.env`, fill in these settings, plus the bucket names and `MEDIA_PUBLIC_BASE_URL`, then set `MEDIA_STORAGE=s3`:
   - `S3_ENDPOINT_URL`: your account ID, which is on the R2 overview page.
   - `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`.
6. Restart:
   ```bash
   docker compose -p niamind -f docker-compose.yml -f deploy/docker-compose.vps.yml up -d
   ```

Photos that are uploaded but never posted are deleted after a day, and a deleted post takes its photos with it.

## 6. Database backups to R2

The worker copies the whole database to a private R2 bucket once a day and keeps the last 30 days.
Photos are already in R2, so this covers everything people have written.

1. Cloudflare → R2 → **Create bucket**, name it `niamind-backups`. Leave public access **off** and don't
   turn on the r2.dev address: this bucket must never be public.
2. R2 → **Manage API tokens** → edit the token Niamind uses, and add `niamind-backups` to its buckets
   (Object Read & Write). If it was made for "all buckets", nothing to change.
3. On the server, add to `~/niamind-api/.env`: `BACKUP_BUCKET=niamind-backups`, then deploy again (or
   `docker compose -p niamind -f docker-compose.yml -f deploy/docker-compose.vps.yml up -d worker`).
4. Make the first one now and check it worked:
   ```bash
   docker compose -p niamind -f docker-compose.yml -f deploy/docker-compose.vps.yml run --rm worker python -m app.cli backup
   ```
   It prints the file name and size, and the file shows up in the bucket under `daily/`.

**Restoring** (only if something went wrong): download the day you want from the bucket (Cloudflare →
R2 → `niamind-backups` → `daily/` → the file → Download), copy it to `~/niamind-api` on the server, then run these
one at a time, with your file's name in step 4:
```bash
cd ~/niamind-api
alias nm='docker compose -p niamind -f docker-compose.yml -f deploy/docker-compose.vps.yml'
nm stop api worker                                                              # 1. nobody can write
nm exec -T postgres pg_dump -U niamind -Fc niamind > before-restore.dump        # 2. keep what's there now, just in case
nm exec -T postgres sh -c "dropdb --force -U niamind niamind && createdb -U niamind niamind"    # 3. start empty
nm exec -T postgres pg_restore -U niamind -d niamind --no-owner < niamind-2026-12-15.dump       # 4. bring it back
nm run --rm migrate                                                             # 5. catch up with newer updates
nm up -d api worker                                                             # 6. open again
```
Then open the app and look at a few posts and your own journal.

- Don't skip step 3: a backup from before an update can't be put on top of a newer database.
- Step 2's file must not be empty (`ls -lh before-restore.dump`) before you go on to step 3.
- `SECRET_KEY` in `.env` must be the same one as when the backup was made, or nobody's journal can be opened.
- Everything written after that backup is lost, so pick the latest good day.

Practised on 24 December 2026 with a copy of the test data, from the same version and from an older one: every row came
back both times.

## 7. Phone notifications (once)

After a deploy that has them, on the server:

```bash
cd ~/niamind-api && cp .env .env.backup && echo >> .env
docker compose -p niamind -f docker-compose.yml -f deploy/docker-compose.vps.yml exec -T api python -m app.cli push-key >> .env
docker compose -p niamind -f docker-compose.yml -f deploy/docker-compose.vps.yml up -d api worker
```

That adds `VAPID_PRIVATE_KEY`. Do it only once: a new key turns notifications off for everyone until they turn them
on again. Without it, the app doesn't offer them.

## Everyday commands

```bash
cd ~/niamind-api
alias nm='docker compose -p niamind -f docker-compose.yml -f deploy/docker-compose.vps.yml'
nm ps                 # what's running
nm logs -f api        # follow the API's logs (email codes appear here while EMAIL_BACKEND=console)
curl https://api.niamind.com/healthz
```

**Rolling back:** each deploy is tagged with its commit, and the last three images are kept:
`IMAGE_TAG=<previous tag> nm up -d --no-build api worker` (see the tags with `docker image ls niamind-api`).
Only do this when the newer release added no database changes.

## Good to know

- **Email codes** print in the API's logs (`EMAIL_BACKEND=console`) until you add SMTP details.
- **Backups:** the database lives in the Docker volume `niamind_pg-data`. Copies go to R2 every day (section 6).
- **Memory:** the whole stack uses up to about 2.3 GB at peak (API 1 GB, worker 512 MB, PostgreSQL 512 MB,
  Redis 192 MB). Lower `WEB_CONCURRENCY` to 1 on a small server.
