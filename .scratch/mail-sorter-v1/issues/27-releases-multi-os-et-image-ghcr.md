# 27: Releases multi-OS et image GHCR

**What to build:** Un tag Git publie automatiquement tous les livrables et la documentation d'installation. Référence : PRD §3.8, ticket de carte « Signature et distribution ».

**Blocked by:** 25 « App installée : coquille Tauri et sidecar »

**Status:** ready-for-agent

- [ ] Matrice GitHub Actions macOS, Windows, Linux en x64 et arm64 : `.dmg`, `.exe`, AppImage, `.deb` publiés dans GitHub Releases
- [ ] Image Docker multi-arch sur GHCR avec tags SemVer (`x.y.z`, `x.y`, `x`) et `latest`
- [ ] Étape de signature/notarisation macOS présente mais désactivée
- [ ] `compose.yml` (127.0.0.1:4810, volume nommé, `unless-stopped`, healthcheck) et `compose.caddy.yml`
- [ ] Documentation : installation Docker et app, « Ouvrir quand même » (macOS), SmartScreen (Windows), reverse proxy Caddy et Traefik, `reset-admin`, sauvegarde
