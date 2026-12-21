#!/usr/bin/env bash
# Set one setting on the server, then restart the API so it takes effect.
#
# Run it on the server (copy it there, or paste it). It changes ~/niamind-api/.env:
#   - if the setting is already there, its line is replaced
#   - if not, it is added at the end
# Nothing else in the file changes, and the file stays readable only by you.
#
#   ./set-server-setting.sh EMAIL_FROM "Niamind <info@niamind.com>"
#   ./set-server-setting.sh SMTP_PASSWORD          <- no value: it asks, and doesn't show what you type
#
# For passwords and keys, leave the value out so it isn't saved in your shell history.
# Add --no-restart at the end to change several settings first and restart once after.
set -euo pipefail

ENV_FILE="${NIAMIND_ENV:-$HOME/niamind-api/.env}"
APP_DIR="$(dirname "$ENV_FILE")"

key="${1:-}"
if [[ -z "$key" || ! "$key" =~ ^[A-Z][A-Z0-9_]*$ ]]; then
  echo "Usage: $0 NAME [value] [--no-restart]   (NAME in capitals, like EMAIL_FROM)" >&2
  exit 1
fi
shift

restart=yes
if [[ "${*: -1}" == "--no-restart" ]]; then
  restart=no
  set -- "${@:1:$#-1}"
fi

if [[ $# -ge 1 ]]; then
  value="$1"
else
  read -r -s -p "$key: " value
  echo
fi
if [[ "$value" == *$'\n'* ]]; then
  echo "A setting can't span lines." >&2
  exit 1
fi

[[ -f "$ENV_FILE" ]] || { echo "No $ENV_FILE here. Run this on the server." >&2; exit 1; }
cp "$ENV_FILE" "$ENV_FILE.before-$key"   # one copy of how it was, in case you want it back

tmp="$(mktemp "$APP_DIR/.env.XXXXXX")"
found=no
while IFS= read -r line || [[ -n "$line" ]]; do
  if [[ "$line" == "$key="* ]]; then
    printf '%s=%s\n' "$key" "$value" >>"$tmp"
    found=yes
  else
    printf '%s\n' "$line" >>"$tmp"
  fi
done <"$ENV_FILE"
[[ "$found" == yes ]] || printf '%s=%s\n' "$key" "$value" >>"$tmp"
chmod 600 "$tmp"
mv "$tmp" "$ENV_FILE"

if [[ "$found" == yes ]]; then echo "Replaced $key."; else echo "Added $key."; fi

if [[ "$restart" == yes ]]; then
  cd "$APP_DIR"
  docker compose -p niamind -f docker-compose.yml -f deploy/docker-compose.vps.yml up -d api worker
  echo "Restarted. The new $key is in use."
else
  echo "Not restarted yet. When you're done, restart with:"
  echo "  cd $APP_DIR && docker compose -p niamind -f docker-compose.yml -f deploy/docker-compose.vps.yml up -d api worker"
fi
