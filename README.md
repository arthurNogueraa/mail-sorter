# Krino

Krino (du grec *krinō*, « trier, discerner ») range vos emails IMAP dans des dossiers, sur les décisions d'un modèle de langage. Chaque Boîte
suit un **Profil de décision** interchangeable : Fournisseur et modèle, consignes, arbre de Catégories et
Stratégie de rangement. Un **Banc d'essai** sert à étiqueter des emails et à comparer des Profils sur des
données réelles, avec un verdict statistique honnête.

- IMAP standard (identifiant et mot de passe sur TLS), sans dépendance à Google ou Microsoft.
- Fournisseurs : OpenAI-compatible (OpenAI, OpenRouter, Ollama, LM Studio…) et Anthropic.
- Mode simulation, journal des décisions, Annulation, Rattrapage de l'historique, coûts et budgets.
- Un seul administrateur. Tout se règle dans l'application.

## Installer

- **Docker** : `docker compose up -d` avec le `compose.yml` des Releases.
- **App** : `.dmg` (macOS), `.exe` (Windows), AppImage et `.deb` (Linux).

Guide complet : [docs/installation.md](docs/installation.md).

Les identifiants techniques gardent le nom d'origine `mail-sorter` : commande, dossier de données, image
Docker et dépôt.

## Développer

```bash
bun install
bun test                 # domaine, API, IMAP (GreenMail en Docker), binaire
bunx playwright test     # parcours navigateur
bun run lint && bunx tsc -p tsconfig.json --noEmit
bun apps/server/src/main.ts --data-dir ./data-dev
```

Structure : `packages/core` (domaine, sans HTTP), `apps/server` (API Hono et binaire), `apps/web` (interface
React), `apps/desktop` (coquille Tauri). Documentation : [PRD](docs/spec/PRD.md),
[journal des décisions](docs/decisions.md), [ADR](docs/adr/), [glossaire](CONTEXT.md).

## Licence

AGPL-3.0 : voir [LICENSE](LICENSE).
