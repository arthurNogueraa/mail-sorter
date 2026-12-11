# 25: App installée : coquille Tauri et sidecar

**What to build:** L'application installable embarque le binaire en sidecar et l'affiche dans sa fenêtre, sans login, protégée par un jeton de session. Référence : PRD §3.7, tickets de carte « Comportement de l'app installée » et « Valider Bun ».

**Blocked by:** 06 « UI de base et accès Docker »

**Status:** ready-for-agent

- [ ] Tauri v2 lance le binaire avec un port libre sur 127.0.0.1, le dossier de données standard de l'OS et un jeton de session aléatoire
- [ ] Toute requête sans le jeton est refusée ; la webview l'utilise de façon transparente
- [ ] La clé maîtresse est stockée dans le trousseau système (Keychain, Credential Manager, Secret Service)
- [ ] À la sortie, le sidecar reçoit SIGTERM et ferme SQLite proprement ; arrêt forcé seulement après délai
- [ ] Aucun processus orphelin après « Quitter » (test manuel documenté sur les 3 OS)
- [ ] Builds locaux `.app`/`.dmg` sur macOS
