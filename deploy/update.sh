#!/bin/sh
# Puts the newest code from GitHub live. Usage, on the server: sh update.sh
# ChatSwarm is away for a few seconds, so don't run it while someone is streaming.
set -eu

# In a function, so sh has read all of it before git replaces this file.
main() {
  cd "$(dirname "$0")"
  docker compose exec -T backup sh /backup.sh
  git pull --ff-only
  # Builds first: if that fails, the running version stays up.
  # Newer Node and Caddy images come along for their security fixes.
  docker compose build --pull chatswarm
  docker compose pull --quiet caddy
  docker compose up -d
  # These read single files from this folder and only see new versions after a restart.
  docker compose restart caddy backup
  for _ in $(seq 30); do
    if docker compose exec -T chatswarm node -e 'fetch("http://localhost:3000/health").then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))' 2>/dev/null; then
      docker image prune -f >/dev/null
      echo "Live: $(git log -1 --format='%h %s')"
      exit 0
    fi
    sleep 1
  done
  docker compose logs --tail 30 chatswarm
  echo "ChatSwarm did NOT start. See the log above."
  exit 1
}
main
