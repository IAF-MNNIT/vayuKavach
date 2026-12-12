#!/bin/sh
# Builds the offline install bundle for IAF: dist/vayu-kavach-<version>.zip (Linux / WSL / macOS version of
# make-bundle.ps1). Needs Docker and zip.
# usage (repository root): sh scripts/make-bundle.sh [version]
set -eu
cd "$(dirname "$0")/.."
VERSION="${1:-$(sed -n 's/.*"version": *"\([0-9.]*\)".*/\1/p' backend-node/package.json | head -n 1)}"
echo "$VERSION" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$' || { echo "Version must look like 1.0.0"; exit 1; }
NAME="vayu-kavach-$VERSION"; OUT="dist/$NAME"
THIRD=$(sed -n 's/^ *image: *\([^ ]*\) *$/\1/p' docker-compose.yml docker-compose.https.yml | grep -v '^vayu-api' | sort -u)
docker build --build-arg "VAYU_VERSION=$VERSION" -t "vayu-api:$VERSION" .
for img in $THIRD; do docker image inspect "$img" >/dev/null 2>&1 || docker pull "$img"; done
rm -rf "$OUT"; mkdir -p "$OUT/docker" "$OUT/scripts" "$OUT/certs"
# shellcheck disable=SC2086
docker save -o "$OUT/images.tar" "vayu-api:$VERSION" $THIRD
cp docker-compose.yml docker-compose.https.yml INSTALL.md "$OUT/"
cp docker/mongo-init.js docker/nginx.conf "$OUT/docker/"
cp scripts/generate-env.sh scripts/generate-env.ps1 scripts/backup.sh scripts/backup.ps1 scripts/restore.sh scripts/restore.ps1 "$OUT/scripts/"
sed "s/^VAYU_VERSION=.*/VAYU_VERSION=$VERSION/" .env.example > "$OUT/.env.example"
printf 'Optional HTTPS: put the certificate here as server.crt and its private key as server.key.\nSee INSTALL.md, section HTTPS.\n' > "$OUT/certs/README.txt"
find "$OUT" -type f \( -name '*.sh' -o -name '*.yml' -o -name '*.conf' -o -name '*.js' -o -name '*.md' -o -name '.env.example' \) -exec sed -i 's/\r$//' {} +
chmod +x "$OUT"/scripts/*.sh
rm -f "dist/$NAME.zip"; (cd dist && zip -qr "$NAME.zip" "$NAME")
(cd dist && sha256sum "$NAME.zip" > "$NAME.zip.sha256")
echo "Bundle: dist/$NAME.zip ($(du -h "dist/$NAME.zip" | cut -f1))"; cat "dist/$NAME.zip.sha256"
