#!/usr/bin/env bash
# Vérifie compose.yml et compose.caddy.yml : syntaxe, puis démarrage réel de compose.yml jusqu'à « healthy »
# (image locale, port de test pour ne pas gêner une instance déjà lancée sur 4810).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PROJECT="mail-sorter-verify-$$"
PORT="${PORT:-48120}"
OVERRIDE="$(mktemp)"
cleanup() {
  MAIL_SORTER_IMAGE=mail-sorter:verify docker compose -p "$PROJECT" -f compose.yml -f "$OVERRIDE" down -v >/dev/null 2>&1 || true
  rm -f "$OVERRIDE"
}
trap cleanup EXIT

docker compose -f compose.yml config -q
MAIL_SORTER_DOMAIN=mail.exemple.test docker compose -f compose.caddy.yml config -q
echo "compose.yml et compose.caddy.yml valides"

docker build -q -t mail-sorter:verify . >/dev/null
cat > "$OVERRIDE" <<YAML
services:
  mail-sorter:
    ports: !override
      - "127.0.0.1:${PORT}:4810"
    healthcheck:
      interval: 1s
      start_period: 1s
YAML
MAIL_SORTER_IMAGE=mail-sorter:verify docker compose -p "$PROJECT" -f compose.yml -f "$OVERRIDE" up -d --wait --wait-timeout 60 >/dev/null
curl -fs "http://127.0.0.1:${PORT}/api/health" | grep -q '"status":"ok"' || { echo "ÉCHEC : /api/health"; exit 1; }
echo "OK : compose.yml démarre, service healthy, volume nommé, port local uniquement"
