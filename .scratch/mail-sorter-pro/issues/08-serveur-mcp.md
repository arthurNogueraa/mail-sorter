# 08: Serveur MCP pour créer des Profils

**What to build:** Claude (ou un autre client MCP) se connecte à mail-sorter avec un jeton créé dans les Réglages, et peut lister, créer et modifier des Règles de tri (Profils), puis lancer un Aperçu pour les essayer, sans jamais lire les secrets.

**Blocked by:** 04 « Traitements longs en arrière-plan » (Aperçu en tâche de fond)

**Status:** ready-for-agent

- [ ] Point d'accès MCP (HTTP « streamable ») sur le serveur, désactivé par défaut, activé dans Réglages > Sécurité
- [ ] Jetons MCP créés, nommés et révoqués dans l'app ; affichés une seule fois
- [ ] Outils : lister les Profils, lire un Profil, créer, modifier, lancer un Aperçu sur une Boîte ; schéma = export de Profil v1
- [ ] Journal des actions faites via MCP
- [ ] Documentation : comment brancher Claude Desktop / Claude Code
