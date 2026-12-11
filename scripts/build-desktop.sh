#!/usr/bin/env bash
# Construit l'app installée pour le système courant : binaire serveur (sidecar), puis paquet Tauri.
# Usage : scripts/build-desktop.sh [bundles…]   (ex. « app dmg » sur macOS ; défaut : ceux de tauri.conf.json)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TRIPLE="$(rustc -vV | sed -n 's/^host: //p')"
EXT=""
case "$TRIPLE" in *windows*) EXT=".exe" ;; esac
SIDECAR="$ROOT/apps/desktop/src-tauri/binaries/mail-sorter-$TRIPLE$EXT"

echo "Binaire serveur pour ${TRIPLE}…"
# Dossier courant temporaire : Bun 1.4 y laisse un fichier .bun-build par compilation.
BUILD_TMP="$(mktemp -d)"
(cd "$BUILD_TMP" && bun build --compile "$ROOT/apps/server/src/main.ts" --outfile "$SIDECAR")
rm -rf "$BUILD_TMP"

echo "Paquet Tauri…"
cd "$ROOT/apps/desktop/src-tauri"
if [ "$#" -gt 0 ]; then
  cargo tauri build --bundles "$@"
else
  cargo tauri build
fi
echo "Paquets : $ROOT/apps/desktop/src-tauri/target/release/bundle/"
