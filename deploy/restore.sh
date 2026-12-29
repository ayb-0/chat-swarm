#!/bin/sh
# Replaces the database with a backup. Usage, from the deploy folder: sh restore.sh backups/<file>.dump
# The app is stopped meanwhile and always started again. All or nothing: if the restore fails,
# the old data stays.
set -eu
[ -f "${1:-}" ] || { echo "Usage: sh restore.sh backups/<file>.dump"; exit 1; }
docker compose up -d --wait postgres
trap 'docker compose up -d chatswarm' EXIT
docker compose stop chatswarm
if docker compose exec -T postgres pg_restore -U chatswarm -d chatswarm \
  --clean --if-exists --no-owner --no-privileges --single-transaction <"$1"; then
  echo "Restored $1"
else
  echo "Restore FAILED. The old data is still there."
  exit 1
fi
