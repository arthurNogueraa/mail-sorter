# Brancher Claude (ou un autre assistant) avec MCP

Krino peut servir de serveur MCP (Model Context Protocol). Un assistant comme Claude peut alors concevoir
vos règles de tri à votre place : lister, créer et modifier des Profils, puis les essayer sur une Boîte avec un
Aperçu.

Ce que l'assistant **ne peut pas** faire :
- lire un mot de passe ou une clé ;
- relier un Profil à une Boîte ou changer le mode de tri ;
- supprimer quoi que ce soit.

Ces actions restent dans l'application. Chaque action faite par ce canal apparaît dans **Réglages > Connexions IA > Dernières actions**.

## 1. Activer et créer un jeton

1. Ouvrez **Réglages > Connexions IA** et cochez « Autoriser les connexions MCP ». Les connexions MCP sont désactivées par défaut.
2. Créez un jeton par assistant (par exemple « Claude Desktop »). Il ne s'affiche **qu'une fois** : copiez-le, ou copiez directement la configuration proposée.
3. Pour couper l'accès d'un assistant, révoquez son jeton.

## 2. Configurer le client

### App installée (macOS, Windows, Linux)

Le port de l'app change à chaque lancement. Le client lance donc une petite passerelle fournie par
l'application, qui retrouve le serveur toute seule. L'app doit être ouverte (elle peut rester dans la barre de menus).

**Claude Desktop** (`claude_desktop_config.json`). L'écran Connexions IA donne les chemins exacts :

```json
{
  "mcpServers": {
    "krino": {
      "command": "/Applications/Krino.app/Contents/MacOS/mail-sorter",
      "args": ["mcp", "--data-dir", "/Users/vous/Library/Application Support/app.mail-sorter.desktop"],
      "env": { "MAIL_SORTER_MCP_TOKEN": "msk_…" }
    }
  }
}
```

Une installation mise à jour depuis une version antérieure peut rester dans `/Applications/mail-sorter.app` :
l'écran Connexions IA donne toujours le chemin exact.

**Claude Code** :

```sh
claude mcp add krino --env MAIL_SORTER_MCP_TOKEN=msk_… -- "<chemin du binaire>" mcp --data-dir "<dossier de données>"
```

### Serveur Docker

Le serveur expose `POST /mcp` (transport HTTP « streamable », réponses JSON) :

```sh
claude mcp add --transport http krino https://krino.example.org/mcp --header "Authorization: Bearer msk_…"
```

Hors de la machine locale, placez Krino derrière un reverse proxy HTTPS : le jeton circule dans chaque requête.

## Outils

| Outil | Rôle |
|---|---|
| `list_profiles`, `get_profile` | Lire les règles de tri existantes |
| `list_templates` | Modèles prêts à l'emploi (Personnel, Indépendant…) |
| `list_decision_models` | Fournisseurs et modèles de décision choisissables (sans clé) |
| `list_mailboxes` | Boîtes reliées (pour l'Aperçu) |
| `create_profile` | Créer un Profil (depuis un modèle ou avec ses propres Catégories) |
| `update_profile` | Nouvelle Version d'un Profil (l'ancienne reste restaurable) |
| `preview_profile` | Essayer un Profil sur les derniers emails d'une Boîte, sans rien déplacer (10 emails au plus) |
| `get_improvement` | Pistes d'amélioration : où chaque Profil se trompe sur 30 jours (Corrections, Annulations, « À vérifier », Corrections fréquentes) et conseils |

Exemple de demande à Claude : « Regarde mes règles de tri Krino, propose une version qui sépare les
factures pro et perso, puis essaie-la sur ma Boîte. »
