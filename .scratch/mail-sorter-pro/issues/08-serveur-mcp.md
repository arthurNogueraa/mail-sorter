# 08: Serveur MCP pour créer des Profils

**What to build:** Claude (ou un autre client MCP) se connecte à mail-sorter avec un jeton créé dans les Réglages, et peut lister, créer et modifier des Règles de tri (Profils), puis lancer un Aperçu pour les essayer, sans jamais lire les secrets.

**Blocked by:** 04 « Traitements longs en arrière-plan » (Aperçu en tâche de fond)

**Status:** done

- [x] Point d'accès MCP (HTTP « streamable ») sur le serveur, désactivé par défaut, activé dans Réglages > Sécurité
- [x] Jetons MCP créés, nommés et révoqués dans l'app ; affichés une seule fois
- [x] Outils : lister les Profils, lire un Profil, créer, modifier, lancer un Aperçu sur une Boîte ; schéma = export de Profil v1
- [x] Journal des actions faites via MCP
- [x] Documentation : comment brancher Claude Desktop / Claude Code

## Comments

**Réalisation (12/12/2026)**
- Transport : HTTP « streamable » sur `POST /mcp`, en JSON-RPC 2.0. Réponses JSON sans flux SSE (`GET /mcp` : 405), notifications en 202, lots acceptés. Versions de protocole 2025-06-18, 2025-03-26 et 2024-11-05. Implémenté sans dépendance : le sous-ensemble nécessaire (initialize, ping, tools/list, tools/call) tient en un module testé.
- Accès : désactivé par défaut (Réglages > Connexions IA). Jetons `msk_…` nommés, affichés une seule fois, seule l'empreinte SHA-256 est gardée, révocables. Dernière utilisation notée. En app installée, `/mcp` échappe au cookie de la coquille, mais pas au contrôle d'hôte local.
- Outils : `list_profiles`, `get_profile`, `list_templates`, `list_decision_models` (sans clé), `list_mailboxes`, `create_profile` (depuis un modèle ou avec ses Catégories), `update_profile` (nouvelle Version), `preview_profile` (10 emails au plus, rien n'est déplacé ni enregistré). Les créations passent par la même validation que l'interface : le modèle doit être un modèle de décision choisissable. Volontairement absents : secrets, mode de tri, liaison Profil–Boîte, suppression.
- Journal : chaque appel d'outil (jeton, outil, succès, résumé), affiché dans « Dernières actions ».
- App installée : le port change à chaque lancement. Le serveur écrit donc `server.json` (port) dans le dossier de données, et `mail-sorter mcp --data-dir …` est une passerelle stdio qui relaie vers `/mcp` avec le jeton de `MAIL_SORTER_MCP_TOKEN`. Elle relit le port à chaque message, au cas où l'app aurait redémarré. L'écran donne les configurations exactes pour Claude Desktop et Claude Code.
- Documentation : `docs/mcp.md`.
- Tests : serveur (`mcp.test.ts` : désactivé, jeton requis, protocole, création refusée puis acceptée, mise à jour, Aperçu sans décision enregistrée, journal, révocation ; `mcp-bridge.test.ts`) ; e2e `connexions-ia.pw.ts`.
