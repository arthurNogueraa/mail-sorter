# 12 : L'app s'appelle Krino

**What to build:** partout où l'utilisateur lit le nom de l'app, il lit « Krino » : logo (mot-symbole), titre
de fenêtre et d'onglet, nom de l'app macOS (.app, .dmg, barre de menus, notifications), écran d'ouverture,
textes de l'interface, configuration MCP proposée (nom du serveur « krino »), aide en ligne de commande, README
et docs. Les identifiants techniques restent « mail-sorter » (dossier de données, trousseau, identifiant de
bundle, dépôt, image Docker, commande `mail-sorter`), pour que les données et réglages existants restent en place
sans migration.

**Blocked by:** 10 : Identité « bleu IA » (le mot-symbole est dessiné avec le nouveau logo)

**Status:** done

- [x] Aucun « mail-sorter » / « mail sorter » visible dans l'interface, la fenêtre ni l'app installée
- [x] Identifiants techniques inchangés ; une installation existante retrouve ses données
- [x] README, docs et charte présentent Krino
- [x] Décision documentée

## Comments
- Interface, fenêtre, menu et infobulle de la barre de menus, notifications, aide CLI, messages d'erreur, sauvegarde (`krino-<date>.msbackup`), export de Profil (`.krino.yaml`), MCP (`krino`), webhooks (textes), README et guides.
- `productName` = Krino (paquets `Krino_…`) ; workflow de Release adapté (`Krino.app.tar.gz`) ; le script `latest.json` ne dépend pas du nom.
- Inchangés : identifiant `app.mail-sorter.desktop`, binaire et commande `mail-sorter`, base `mail-sorter.sqlite`, trousseau, `MAIL_SORTER_MCP_TOKEN`, format `mail-sorter-profile`, `app.name` des webhooks, clé du thème, dépôt et image Docker.
- Tests : 395 bun, 25 e2e (libellés mis à jour).
