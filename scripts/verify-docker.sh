#!/usr/bin/env bash
# Vérifie l'image Docker : build, démarrage avec /data en volume, /api/health, arrêt propre (code 0).
set -euo pipefail
IMAGE="mail-sorter:verify"
NAME="mail-sorter-verify-$$"
PORT="${PORT:-48110}"
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; docker volume rm -f "$NAME-data" >/dev/null 2>&1 || true; }
trap cleanup EXIT

docker build -q -t "$IMAGE" . >/dev/null
# Sonde de santé accélérée pour la vérification (30 s dans l'image).
docker run -d --name "$NAME" -p "127.0.0.1:$PORT:4810" -v "$NAME-data:/data" --health-interval=1s --health-start-period=1s "$IMAGE" >/dev/null

body=""
for _ in $(seq 1 50); do
  body=$(curl -fs "http://127.0.0.1:$PORT/api/health" || true)
  [ -n "$body" ] && break
  sleep 0.2
done
echo "health : $body"
echo "$body" | grep -q '"status":"ok"' || { echo "ÉCHEC : /api/health ne répond pas"; docker logs "$NAME"; exit 1; }
echo "$body" | grep -q '"dataDir":"/data"' || { echo "ÉCHEC : dataDir attendu /data"; exit 1; }
echo "$body" | grep -q '"platform":"linux"' || { echo "ÉCHEC : plateforme attendue linux"; exit 1; }

curl -fs "http://127.0.0.1:$PORT/" | grep -q 'id="root"' || { echo "ÉCHEC : UI non servie à la racine"; exit 1; }
echo "UI servie à la racine"
docker logs "$NAME" 2>&1 | grep -Eq "code de configuration [A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}" || { echo "ÉCHEC : code de configuration absent des logs"; exit 1; }
echo "code de configuration présent dans les logs du conteneur"

docker exec "$NAME" test -f /data/mail-sorter.sqlite || { echo "ÉCHEC : base SQLite absente de /data"; exit 1; }
echo "base SQLite présente dans le volume /data"

uid=$(docker exec "$NAME" id -u)
[ "$uid" = "10001" ] || { echo "ÉCHEC : le serveur tourne avec l'UID $uid au lieu de 10001 (non root)"; exit 1; }
echo "serveur lancé sans privilège (UID 10001)"

health=""
for _ in $(seq 1 30); do
  health=$(docker inspect "$NAME" --format '{{.State.Health.Status}}')
  [ "$health" = "healthy" ] && break
  sleep 0.5
done
[ "$health" = "healthy" ] || { echo "ÉCHEC : sonde de santé à l'état « $health »"; exit 1; }
echo "sonde de santé : healthy"

docker stop -t 10 "$NAME" >/dev/null
code=$(docker inspect "$NAME" --format '{{.State.ExitCode}}')
[ "$code" = "0" ] || { echo "ÉCHEC : code de sortie $code au lieu de 0"; docker logs "$NAME"; exit 1; }
echo "OK : image Docker vérifiée (arrêt propre, code 0)"
