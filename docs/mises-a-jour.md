# Mises à jour

## Ce que voit l'utilisateur

- **Docker** : un bandeau signale une nouvelle version, avec le lien vers ses notes. La mise à jour se fait
  avec `docker compose pull && docker compose up -d`.
- **App installée** : la nouvelle version est proposée par une notification et dans le menu de l'icône
  (« Installer la version x.y.z »). L'app arrête proprement son serveur (Passage en cours terminé, base
  fermée), installe la mise à jour, puis redémarre.
- Dans les deux cas, la nouvelle version **migre la base au démarrage**. Elle en fait d'abord une copie, et
  revient à l'état d'avant si une migration échoue. Une version plus ancienne refuse une base plus récente.
  Commande de retour arrière : `restore-before-upgrade` (voir [Installation](installation.md)).

## Vérification des nouvelles versions

Le serveur interroge l'API GitHub du dépôt d'origine (`/repos/<propriétaire>/<nom>/releases/latest`) au plus
**une fois par jour**. Aucune donnée n'est envoyée : seul l'en-tête `User-Agent: mail-sorter/<version>`,
exigé par GitHub. La vérification se désactive dans Réglages > Mises à jour. La coquille de l'app installée
respecte ce réglage. Les préversions ne sont jamais proposées.

Le dépôt d'origine est inscrit dans les livrables au moment de la Release (`scripts/set-version.ts`). Dans
une version de développement, la vérification est indisponible.

## Signature des mises à jour de l'app installée

Les paquets de mise à jour sont signés par la **clé du projet**. L'app installée ne les accepte que si la
signature correspond à la clé publique inscrite dans `apps/desktop/src-tauri/tauri.conf.json`.

- La clé privée a été générée **hors du dépôt** : `~/.tauri/mail-sorter-updater.key`, protégée par le mot de
  passe aléatoire de `~/.tauri/mail-sorter-updater.password` (fichiers `600`).
- Pour publier des mises à jour, déclarez deux **secrets GitHub** dans le dépôt :
  - `TAURI_SIGNING_PRIVATE_KEY` : le contenu de `mail-sorter-updater.key` ;
  - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` : le contenu de `mail-sorter-updater.password`.
- Sans ces secrets, la Release est quand même publiée, avec un avertissement, mais sans `latest.json` :
  l'app installée ne se met alors pas à jour d'elle-même.
- **Gardez une copie hors ligne de la clé et du mot de passe.** Sans eux, les installations existantes ne
  peuvent plus être mises à jour automatiquement : il faudrait publier une nouvelle clé publique et faire
  réinstaller l'app à la main.
- Ne versionnez jamais la clé privée. Le dépôt ne contient que la clé publique.

## Fonctionnement de la Release

Le workflow `release.yml` construit les paquets avec les artefacts de mise à jour signés (archive `.app.tar.gz`
sous macOS, installateur NSIS sous Windows, AppImage sous Linux, chacun avec son `.sig`). Il génère ensuite
`latest.json` (`scripts/latest-json.ts`), le manifeste que l'updater lit à l'adresse
`https://github.com/<propriétaire>/<nom>/releases/latest/download/latest.json`. Un paquet sans signature
n'y figure jamais.
