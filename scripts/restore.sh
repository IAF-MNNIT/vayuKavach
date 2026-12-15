#!/bin/sh
# Restores a backup made by scripts/backup.sh. REPLACES all current data with the backup: records, photos, accounts,
# administrators, settings and the activity log.
#   1. backs up the present data first, so that the step can be undone
#   2. stops the API, replaces the database and the photos
#   3. brings the database up to date (a backup of an older version works too) and starts the API again
# Everybody signs in again afterwards. Phones notice the restore and download the data from the start.
# usage: sh scripts/restore.sh backups/<date-time> [--yes]
#   --yes skips the confirmation question (for scripts)
set -eu
cd "$(dirname "$0")/.."
DIR="${1:-}"
[ -n "$DIR" ] && [ -f "$DIR/vayu-db.archive.gz" ] || { echo "usage: sh scripts/restore.sh backups/<date-time> [--yes]"; exit 1; }
# a damaged file must be noticed before anything is deleted
docker compose exec -T mongo gzip -t < "$DIR/vayu-db.archive.gz" || { echo "The backup is damaged (or the database is not running): nothing was changed."; exit 1; }
if [ "${2:-}" != "--yes" ]; then
  printf "This replaces ALL current data with the backup in %s. Type YES to continue: " "$DIR"
  read -r answer
  [ "$answer" = "YES" ] || { echo "Cancelled."; exit 1; }
fi
echo "Present data:"
sh scripts/backup.sh
# JavaScript for the database, run as its root user
run_js() { docker compose exec -T mongo sh -c 'mongosh --quiet --norc --username root --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --eval "$1"' sh "$1" >/dev/null; }

docker compose stop api
# the whole database goes, not just the collections in the backup: what a newer version added must not stay behind
run_js "db.getSiblingDB('vayu').dropDatabase()"
docker compose exec -T mongo sh -c 'mongorestore --quiet --username root --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --nsInclude "vayu.*" --archive --gzip' < "$DIR/vayu-db.archive.gz"
# new epoch: every phone throws its copy away and syncs from the start, so nothing restored-over is kept
run_js "db.getSiblingDB('vayu').meta.updateOne({_id:'epoch'},{\$set:{value:require('crypto').randomBytes(8).toString('hex')}},{upsert:true})"
if [ -f "$DIR/api-data.tar.gz" ]; then docker compose run --rm -T --no-deps api tar xzf - -C /data < "$DIR/api-data.tar.gz"; fi
docker compose run --rm migrate
docker compose start api
echo "Restored from $DIR. Everybody signs in again; phones download the data again at their next sync."
