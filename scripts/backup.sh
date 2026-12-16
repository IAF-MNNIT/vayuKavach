#!/bin/sh
# Backs up the database and the photos into backups/<date-time>/ (run from anywhere; the server keeps running).
#   vayu-db.archive.gz   mongodump of the vayu database (records, accounts, administrators, activity log, settings)
#   api-data.tar.gz      the api-data volume (uploaded photos)
# Left out: who is signed in at the moment, and one-time passwords that are waiting. After a restore everybody signs in
# again, so a session that was ended in the meantime cannot come back to life.
# Copy the backups folder to another machine or disk: a backup on the same disk does not survive a disk failure. Keep a
# copy of .env in another safe place as well: without its AUDIT_SECRET a restored activity log cannot be verified.
# usage: sh scripts/backup.sh
set -eu
cd "$(dirname "$0")/.."
umask 077
STAMP=$(date +%Y-%m-%d_%H%M%S)
OUT="backups/$STAMP"
mkdir -p "$OUT"
docker compose exec -T mongo sh -c 'mongodump --quiet --username root --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --db vayu --excludeCollection sessions --excludeCollection otpChallenges --archive --gzip' > "$OUT/vayu-db.archive.gz"
docker compose exec -T api tar czf - -C /data . > "$OUT/api-data.tar.gz"
[ -s "$OUT/vayu-db.archive.gz" ] && [ -s "$OUT/api-data.tar.gz" ] || { echo "Backup FAILED: an output file is empty"; exit 1; }
echo "Backup written to $OUT ($(du -sh "$OUT" | cut -f1))"
