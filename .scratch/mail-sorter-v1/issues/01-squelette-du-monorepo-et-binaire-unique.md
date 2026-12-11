# 01: Squelette du monorepo et binaire unique

**What to build:** Le dépôt devient un monorepo Bun (core, server, web, desktop). Le serveur se compile en un seul binaire qui démarre avec `--data-dir`, `--host` et `--port` (aucune variable d'environnement métier) et répond sur `/api/health`, en local comme dans une image Docker générique. La CI vérifie chaque changement. Référence : PRD §2, ADR 0001.

**Blocked by:** Aucun (peut démarrer immédiatement)

**Status:** ready-for-agent

- [ ] Le binaire compilé démarre sur macOS et Linux et `/api/health` renvoie version, plateforme et répertoire de données
- [ ] Une image Docker `debian-slim` lance le binaire en `ENTRYPOINT` avec `/data` en volume ; `docker stop` arrête proprement (code 0)
- [ ] Le binaire refuse de démarrer sans `--data-dir` et documente ses arguments via `--help`
- [ ] La CI exécute lint, `bun test` et la compilation du binaire sur chaque push
- [ ] Le domaine (`core`) n'a aucune dépendance HTTP
