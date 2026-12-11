# 28: Mises à jour

**What to build:** Les utilisateurs sont informés des nouvelles versions et l'app installée se met à jour elle-même. Référence : PRD §3.8.

**Blocked by:** 27 « Releases multi-OS et image GHCR »

**Status:** ready-for-agent

- [ ] Updater Tauri : vérifie GitHub Releases, propose la mise à jour, paquets signés par la clé du projet
- [ ] En Docker, l'UI signale qu'une nouvelle version est disponible avec lien vers les notes de version
- [ ] Une mise à jour déclenche les migrations sûres du ticket « Base SQLite et migrations sûres »
