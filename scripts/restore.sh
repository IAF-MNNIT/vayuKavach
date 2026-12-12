#!/bin/sh
# Restores a backup made by scripts/backup.sh. REPLACES the current database with the backup.
# Phones notice the restore and download the data again (a new data epoch is set).
# usage: sh scripts/restore.sh backups/<date-time> [--yes]
#   --yes skips the confirmation question (for scripts)
set -eu
cd "$(dirname "$0")/.."
DIR="${1:-}"
[ -n "$DIR" ] && [ -f "$DIR/vayu-db.archive.gz" ] || { echo "usage: sh scripts/restore.sh backups/<date-time> [--yes]"; exit 1; }
if [ "${2:-}" != "--yes" ]; then
  printf "This replaces ALL current data with the backup in %s. Type YES to continue: " "$DIR"
  read -r answer
  [ "$answer" = "YES" ] || { echo "Cancelled."; exit 1; }
fi
docker compose exec -T mongo sh -c 'mongorestore --quiet --username root --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --nsInclude "vayu.*" --drop --archive --gzip' < "$DIR/vayu-db.archive.gz"
# new epoch: every phone throws its copy away and syncs from the start, so nothing restored-over is kept
docker compose exec -T mongo sh -c 'mongosh --quiet --norc --username root --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --eval "db.getSiblingDB(\"vayu\").meta.updateOne({_id:\"epoch\"},{\$set:{value:require(\"crypto\").randomBytes(8).toString(\"hex\")}},{upsert:true})"' >/dev/null
if [ -f "$DIR/api-data.tar.gz" ]; then docker compose exec -T api tar xzf - -C /data < "$DIR/api-data.tar.gz"; fi
docker compose restart api
echo "Restored from $DIR. Phones will download the data again at their next sync."
