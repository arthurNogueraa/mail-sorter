# 01: Squelette du monorepo et binaire unique

**What to build:** Le dépôt devient un monorepo Bun (core, server, web, desktop). Le serveur se compile en un seul binaire qui démarre avec `--data-dir`, `--host` et `--port` (aucune variable d'environnement métier) et répond sur `/api/health`, en local comme dans une image Docker générique. La CI vérifie chaque changement. Référence : PRD §2, ADR 0001.

**Blocked by:** Aucun (peut démarrer immédiatement)

**Status:** done (CI GitHub à confirmer au premier push)

- [x] Le binaire compilé démarre sur macOS et Linux et `/api/health` renvoie version, plateforme et répertoire de données
- [x] Une image Docker `debian-slim` lance le binaire en `ENTRYPOINT` avec `/data` en volume ; `docker stop` arrête proprement (code 0)
- [x] Le binaire refuse de démarrer sans `--data-dir` et documente ses arguments via `--help`
- [x] La CI exécute lint, `bun test` et la compilation du binaire sur chaque push
- [x] Le domaine (`core`) n'a aucune dépendance HTTP

## Comments

2026-12-11 : implémenté en TDD sur 4 seams validés : arguments de lancement, API HTTP en mémoire, binaire compilé de bout en bout, image Docker.
- `bun test` : 13 tests verts. Le binaire réel (85 Mo, macOS arm64) est compilé et piloté par les tests e2e : health, création du répertoire de données, SIGTERM → code 0, refus sans `--data-dir`, `--help`.
- `scripts/verify-docker.sh` : image multi-étapes (`oven/bun:1.4.5` → `debian:bookworm-slim`), `/data` en volume, `--host 0.0.0.0` dans l'`ENTRYPOINT`, health Linux arm64, `docker stop` → code 0.
- Lint Biome : la règle `noRestrictedImports` interdit `hono`, `node:http(s)` et `react` dans `packages/core`.
- Non vérifié : l'exécution réelle du workflow GitHub Actions, faute de dépôt distant. Le YAML est valide.
