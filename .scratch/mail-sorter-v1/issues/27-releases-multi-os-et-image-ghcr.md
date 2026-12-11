# 27: Releases multi-OS et image GHCR

**What to build:** Un tag Git publie automatiquement tous les livrables et la documentation d'installation. Référence : PRD §3.8, ticket de carte « Signature et distribution ».

**Blocked by:** 25 « App installée : coquille Tauri et sidecar »

**Status:** done

- [x] Matrice GitHub Actions macOS, Windows, Linux en x64 et arm64 : `.dmg`, `.exe`, AppImage, `.deb` publiés dans GitHub Releases
- [x] Image Docker multi-arch sur GHCR avec tags SemVer (`x.y.z`, `x.y`, `x`) et `latest`
- [x] Étape de signature/notarisation macOS présente mais désactivée
- [x] `compose.yml` (127.0.0.1:4810, volume nommé, `unless-stopped`, healthcheck) et `compose.caddy.yml`
- [x] Documentation : installation Docker et app, « Ouvrir quand même » (macOS), SmartScreen (Windows), reverse proxy Caddy et Traefik, `reset-admin`, sauvegarde

## Comments

- **Non exécuté sur GitHub** : le dépôt n'est pas encore poussé (accord de l'utilisateur requis). Les workflows sont validés localement par **actionlint** (avec shellcheck). Les briques sont vérifiées une à une : construction des paquets macOS (ticket 25), image Docker multi-usage (`verify-docker.sh`), compose (`verify-compose.sh`), commandes de la documentation exécutées sur l'image.
- `release.yml`, déclenché par un tag `vX.Y.Z` :
  1. Vérifications (lint, types, tests).
  2. Release en **brouillon**.
  3. En parallèle : matrice de l'app installée (macOS arm64 et x64, Windows x64 et arm64, Linux x64 et arm64), image Docker et fichiers compose.
  4. Publication : `SHA256SUMS.txt`, puis la Release passe en public d'un coup.
  Une Release incomplète n'est donc jamais visible.
- Windows arm64 est marqué **expérimental** (un échec ne bloque pas la Release) : Bun et Tauri y sont récents.
- Version : `scripts/set-version.ts` applique la version du tag au binaire, à `tauri.conf.json` et à `Cargo.toml` (refus d'une version qui n'est pas SemVer).
- Image GHCR : `linux/amd64` et `linux/arm64` (QEMU), étiquettes `x.y.z`, `x.y`, `x` (sauf en 0.x, où `0` n'aurait pas de sens) et `latest` (sauf préversions). SBOM et provenance `mode=max` dans l'image.
- **Attestations de provenance** (`actions/attest-build-provenance`) pour chaque paquet et pour l'image, vérifiables avec `gh attestation verify`.
- Signature et notarisation macOS : les étapes sont présentes mais désactivées. Elles s'activent avec la variable de dépôt `MACOS_SIGNING=true` et les secrets Apple, documentés dans le workflow.
- Image durcie au passage : utilisateur **non root** (UID 10001), `HEALTHCHECK` intégré (nouvelle sous-commande `mail-sorter healthcheck`, l'image n'ayant pas `curl`), `STOPSIGNAL SIGTERM`. `verify-docker.sh` vérifie l'UID et l'état `healthy`.
- `compose.yml` : port publié sur `127.0.0.1:4810` seulement, volume nommé, `unless-stopped`, sonde de santé, `stop_grace_period: 20s` (le serveur prend jusqu'à 10 s pour finir un Passage). `compose.caddy.yml` : aucun port publié pour mail-sorter, Caddy en HTTPS automatique, en-têtes de sécurité, démarrage après la santé de mail-sorter. Dans le dépôt, l'image porte `VOTRE-COMPTE`, remplacé par le propriétaire réel dans les fichiers joints à chaque Release. `MAIL_SORTER_IMAGE` permet de tester une image locale (c'est une variable de déploiement, pas un réglage de l'application).
- CI : vérification des fichiers compose dans le job Docker, et nouveau job Rust (`cargo fmt --check`, `clippy -D warnings`) pour la coquille.
- Documentation : `docs/installation.md` (Docker, mises à jour et retour arrière, Caddy, Traefik, app installée avec « Ouvrir quand même » sous macOS et SmartScreen sous Windows, `reset-admin`, sauvegarde, journaux, vérification des sommes et des attestations) et `README.md`. En vérifiant la doc, une commande `restore-before-upgrade` incorrecte a été corrigée : l'`ENTRYPOINT` exige `--entrypoint`.
