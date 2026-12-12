#!/bin/sh
# Creates .env next to docker-compose.yml with long random secrets. Does nothing if .env already exists.
# usage: sh scripts/generate-env.sh
set -eu
cd "$(dirname "$0")/.."
if [ -f .env ]; then echo ".env already exists: left unchanged."; exit 0; fi
rand() { LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c "$1"; }
VERSION=$(sed -n 's/^VAYU_VERSION=//p' .env.example 2>/dev/null | head -n 1)
API_KEY=$(rand 32)
umask 077
cat > .env <<EOF
# Created by scripts/generate-env.sh on $(date). Never share or commit this file.
VAYU_VERSION=${VERSION:-1.0.0}
PORT=4000
MONGO_ROOT_PASSWORD=$(rand 32)
MONGO_APP_PASSWORD=$(rand 32)
JWT_SECRET=$(rand 48)
API_KEY=$API_KEY
ADMIN_TOKEN=
CORS_ORIGIN=
HTTPS_PORT=443
EOF
echo "Created .env with new random secrets."
echo "Access key for the phones (Settings > Access key): $API_KEY"
