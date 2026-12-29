#!/bin/sh
# Writes one backup. It gets its real name only when complete, so a full disk or a crash
# never leaves a broken file that looks like a backup, and never removes older good ones.
set -eu
file="/backups/chatswarm-$(date -u +%Y%m%d-%H%M%S).dump"
umask 077
trap 'rm -f "$file.partial"' EXIT
pg_dump -h postgres -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --file="$file.partial"
mv "$file.partial" "$file"
find /backups -name 'chatswarm-*.dump' -mtime +14 -delete
echo "Backup written: $file"
