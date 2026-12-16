#!/bin/sh
# Creates .env next to docker-compose.yml: a copy of .env.example with long random secrets filled in.
# An existing .env is left unchanged, unless one of these options asks for a change:
#   --update                   for an .env of an older version: adds the settings it does not have yet and sets the
#                              version to the one of this package. Values that are already there are kept.
#   --supreme-admin <mobile>   sets SUPREME_ADMIN_MOBILE_NUMBER (10 digits)
#   --testing                  switches on docker-compose.testing.yml: every one-time password is 123456 and no SMS is
#                              sent. Never use it on a server with real data.
# usage: sh scripts/generate-env.sh [--update] [--supreme-admin 9876543210] [--testing]
set -eu
cd "$(dirname "$0")/.."
umask 077
fail() { echo "$1" >&2; exit 1; }

UPDATE=""; TESTING=""; SUPREME=""
while [ $# -gt 0 ]; do
  case "$1" in
    --update) UPDATE=1 ;;
    --testing) TESTING=1 ;;
    --supreme-admin) SUPREME="${2:-}"; [ $# -gt 1 ] && shift
      echo "$SUPREME" | grep -Eq '^[6-9][0-9]{9}$' || fail "--supreme-admin needs a 10-digit mobile number" ;;
    *) fail "Unknown option $1 (see the first lines of scripts/generate-env.sh)" ;;
  esac
  shift
done
[ -f .env.example ] || fail ".env.example is missing: run this script in the complete Vayu Kavach folder"
if [ -n "$TESTING" ] && [ ! -f docker-compose.testing.yml ]; then fail "This package has no docker-compose.testing.yml: it is meant for production only"; fi

# Rights of the files in this folder. Other users of this computer must not change them (root's nightly backup runs one
# of them) and must not read the settings or the backups: version 1 left some of this open. The database container, which
# is another user too, must be able to read its setup file, however strict the umask was when the package was unzipped.
chmod o-w . ./*.yml .env.example certs 2>/dev/null || true
chmod -R o-w docker scripts 2>/dev/null || true
chmod a+r docker/mongo-init.js 2>/dev/null || true
for private in .env backups; do [ ! -e "$private" ] || chmod o-rwx "$private" 2>/dev/null || true; done

rand() { LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c "$1"; }
template() { tr -d '\r' <.env.example; }
has() { grep -q "^$1=" .env; }
value() { sed -n "s/^$1=//p" .env | head -n 1 | tr -d '\r'; }
# set_key NAME VALUE: replaces the line, or adds it at the end
set_key() {
  if has "$1"; then
    KEY="$1=" VALUE="$2" awk 'index($0, ENVIRON["KEY"]) == 1 && !done { print ENVIRON["KEY"] ENVIRON["VALUE"]; done = 1; next } { print }' .env >.env.new
    cat .env.new >.env; rm -f .env.new
  else printf '%s=%s\n' "$1" "$2" >>.env; fi
}
VERSION=$(template | sed -n 's/^VAYU_VERSION=//p')

if [ ! -f .env ]; then
  { echo "# Created by scripts/generate-env.sh on $(date '+%Y-%m-%d %H:%M'). Never share or commit this file."; template; } >.env
  set_key MONGO_ROOT_PASSWORD "$(rand 32)"
  set_key MONGO_APP_PASSWORD "$(rand 32)"
  set_key JWT_SECRET "$(rand 48)"
  set_key AUDIT_SECRET "$(rand 48)"
  set_key API_KEY "$(rand 32)"
  echo "Created .env with new random secrets."
  echo "Access key for the phones (Settings > Access key): $(value API_KEY)"
else
  [ -z "$(tail -c 1 .env)" ] || echo >>.env   # so that a new line does not end up behind the last one
  MISSING=$(template | sed -n 's/^\([A-Z][A-Z0-9_]*\)=.*/\1/p' | while read -r k; do has "$k" || echo "$k"; done)
  if [ -n "$UPDATE" ]; then
    if [ -n "$MISSING" ]; then
      printf '\n# Added by scripts/generate-env.sh --update on %s. Explained in .env.example.\n' "$(date '+%Y-%m-%d %H:%M')" >>.env
      for k in $MISSING; do
        case "$k" in
          JWT_SECRET|AUDIT_SECRET) set_key "$k" "$(rand 48)" ;;
          API_KEY) set_key "$k" "$(rand 32)" ;;
          # the database already has its passwords: a new one here would only lock the server out
          MONGO_ROOT_PASSWORD|MONGO_APP_PASSWORD) echo "  $k is missing: enter the password the database was created with"; continue ;;
          *) set_key "$k" "$(template | sed -n "s/^$k=//p")" ;;
        esac
        echo "  added $k"
      done
    fi
    OLD=$(value VAYU_VERSION)
    if [ "$OLD" != "$VERSION" ]; then set_key VAYU_VERSION "$VERSION"; echo "  VAYU_VERSION: $OLD -> $VERSION"; fi
    if has ADMIN_TOKEN; then echo "  ADMIN_TOKEN is no longer used: you can delete the line"; fi
    echo ".env is up to date."
  elif [ -n "$MISSING" ]; then
    echo ".env already exists: left unchanged. Settings it does not have yet (add them with --update):"
    for k in $MISSING; do echo "  $k"; done
  elif [ -z "$SUPREME$TESTING" ]; then echo ".env already exists: left unchanged."; fi
fi

if [ -n "$SUPREME" ]; then set_key SUPREME_ADMIN_MOBILE_NUMBER "$SUPREME"; echo "Supreme Admin of the admin portal: $SUPREME"; fi
if [ -n "$TESTING" ]; then
  FILES=$(value COMPOSE_FILE)
  if [ -z "$FILES" ]; then FILES=docker-compose.yml; [ ! -f docker-compose.override.yml ] || FILES="$FILES:docker-compose.override.yml"; fi
  case ":$FILES:" in *:docker-compose.testing.yml:*) ;; *) FILES="$FILES:docker-compose.testing.yml" ;; esac
  set_key COMPOSE_PATH_SEPARATOR :
  set_key COMPOSE_FILE "$FILES"
  echo "!! TEST MODE is on: every one-time password is $(value OTP_TEST_VALUE) and no SMS is sent."
  echo "!! To end it, delete the lines COMPOSE_PATH_SEPARATOR and COMPOSE_FILE from .env and run: docker compose up -d"
fi
if [ -z "$(value SUPREME_ADMIN_MOBILE_NUMBER)" ]; then
  echo "For the admin portal, enter the Supreme Admin's mobile number: sh scripts/generate-env.sh --supreme-admin <mobile>"
fi
