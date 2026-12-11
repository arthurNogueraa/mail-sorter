# 28: Mises à jour

**What to build:** Les utilisateurs sont informés des nouvelles versions et l'app installée se met à jour elle-même. Référence : PRD §3.8.

**Blocked by:** 27 « Releases multi-OS et image GHCR »

**Status:** done

- [x] Updater Tauri : vérifie GitHub Releases, propose la mise à jour, paquets signés par la clé du projet
- [x] En Docker, l'UI signale qu'une nouvelle version est disponible avec lien vers les notes de version
- [x] Une mise à jour déclenche les migrations sûres du ticket « Base SQLite et migrations sûres »

## Comments

- Vérification des nouvelles versions côté serveur (`UpdateService`) : au plus une fois par jour, auprès de l'API GitHub du dépôt d'origine, **sans aucune donnée envoyée** (seul le `User-Agent`, exigé par GitHub). Activée par défaut, désactivable dans Réglages > Mises à jour, avec un bouton « Vérifier maintenant ». Les préversions ne sont jamais proposées (`isNewerVersion` dans `core`). Seuls les liens `https://github.com/…` sont retenus comme notes de version.
- Le dépôt d'origine est une **constante de build** (`build-info.ts`), inscrite par `scripts/set-version.ts <version> <propriétaire/nom>` dans le workflow de Release, avec l'adresse de l'updater. Ce n'est pas un réglage. Dans une version de développement, la vérification est simplement indisponible : aucune requête réseau pendant les tests.
- UI : bandeau « Nouvelle version x.y.z disponible » avec le lien vers les notes. En Docker, il rappelle la commande de mise à jour. Dans l'app installée, il renvoie au menu de l'icône.
- **Updater Tauri** :
  - Vérification 60 s après le lancement, puis toutes les 6 h, si la vérification n'est pas désactivée.
  - Notification une seule fois par version, et entrée « Installer la version x.y.z » dans le menu de l'icône.
  - À l'installation : arrêt propre du serveur (même chemin que « Quitter »), téléchargement et installation, puis redémarrage. La nouvelle version migre la base au démarrage, avec copie préalable (tests existants de la base : copie, retour arrière en cas d'échec, refus d'une base plus récente).
- **Signature** : une paire de clés dédiée a été générée **hors du dépôt** (`~/.tauri/mail-sorter-updater.key`, mot de passe aléatoire dans `mail-sorter-updater.password`, fichiers 600). Seule la clé publique est dans `tauri.conf.json`. Les artefacts signés ne sont produits que si le secret `TAURI_SIGNING_PRIVATE_KEY` est fourni. Les constructions locales ne demandent aucune clé.
- Release :
  - L'archive macOS de mise à jour est renommée par architecture (même nom par défaut pour arm64 et x64).
  - `.sig` publiés.
  - `latest.json` généré par `scripts/latest-json.ts` : une entrée par plateforme **signée seulement**, et un manifeste absent s'il n'y a aucune signature.
- Vérifié localement : construction signée (`.app.tar.gz` + `.sig`), puis `latest.json` généré sur le résultat. actionlint propre.
- **Incident pendant la vérification finale** : Bun 1.4.5 laisse un fichier temporaire `.bun-build` dans le dossier courant à chaque `--compile`. 283 fichiers, soit 23 Go, s'étaient accumulés dans `apps/server` au fil des tests. Ils sont supprimés, et les compilations (tests, Playwright, `build-desktop.sh`, `compile`) se font maintenant depuis un dossier temporaire. Le `.dockerignore` exclut aussi ces fichiers et `src-tauri`. Avant ce correctif, une construction Docker a envoyé ce contexte énorme et saturé le disque de Docker Desktop, passé en lecture seule. `verify-docker.sh` n'a donc pas pu être rejoué pour ce ticket (l'image n'a pas changé depuis le ticket 27, sauf le `.dockerignore`). Il faut redémarrer Docker Desktop, ce qui demande l'accord de l'utilisateur.
- Tests : `semver.test.ts` (core), `updates.test.ts` (signalement, fréquence d'un jour, désactivation, version de développement), `latest-json.test.ts`, `desktop-life.test.ts` (réglage transmis à la coquille).
