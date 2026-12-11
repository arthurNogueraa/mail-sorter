# Choix de la stack et de l'architecture

Type: grilling
Status: resolved
Blocked by: 01, 02, 10

## Question

Quelle stack retenir (langage, framework web, UI, planificateur, base de données, file de tâches) pour produire, à partir d'un même code, une image Docker générique **et** des applications installables (`.dmg`, `.exe`, exécutable Linux), avec tout le paramétrage fait ensuite dans l'application ? À trancher à partir des recherches IMAP, LLM et packaging : Python/FastAPI, TypeScript/Node ou Laravel ; SQLite ou Postgres ; planificateur dans le processus ou worker séparé ; découpage en modules (connecteur IMAP, moteur de décision, planificateur, Banc d'essai, UI).

## Answer

Décidé avec l'utilisateur le 2026-12-11. ADR : [0001 : un seul binaire Bun, servi par Docker ou embarqué dans Tauri](../../../docs/adr/0001-stack-bun-tauri.md).

- **Langage et runtime** : TypeScript sur **Bun**, compilé en **binaire unique**. Le même binaire sert d'`ENTRYPOINT` à l'image Docker et de sidecar à l'app installée. Il ne prend qu'un argument au lancement : le répertoire de données. **Conditionnel** à [Valider Bun : imapflow, bun:sqlite et sidecar Tauri notarisé](14-prototype-validation-bun.md) ; si le prototype échoue, on passe à **Node SEA** (même code, `node:sqlite`).
- **App installée** : coquille **Tauri v2** (icône de barre de menus, lancement à l'ouverture de session, mise à jour) avec le binaire en sidecar. La webview pointe sur le serveur local.
- **Serveur HTTP** : **Hono**, validation zod et client typé pour le front.
- **UI** : **React + Vite** en SPA, construite puis embarquée dans le binaire.
- **Données** : **SQLite** partout (un fichier dans le répertoire de données), accédé avec **Drizzle ORM** (schéma TS, migrations générées).
- **Exécution** : **un seul processus**. **croner** déclenche la Planification de chaque Boîte ; une **table de tâches SQLite maison** assure la reprise après redémarrage et le rattrapage. Les Comparaisons du Banc d'essai passent par la même file.
- **IMAP** : **imapflow**.
- **LLM** : SDK officiels **`openai`** (URL configurable : OpenAI, OpenRouter, Ollama, LM Studio) et **`@anthropic-ai/sdk`**, derrière une **couche maison** qui valide la réponse avec zod. **Aucune dépendance Vercel** (Vercel AI SDK écarté par l'utilisateur).
- **Dépôt** : monorepo **Bun workspaces** : `apps/server`, `apps/web`, `apps/desktop`, `packages/core`. Le domaine (Boîte, Profil de décision, Stratégie de rangement, Banc d'essai) reste dans `core`, sans dépendance HTTP.
- **Tests** : **bun test** (domaine et API, serveur IMAP de test en conteneur, ex. GreenMail) et **Playwright** pour l'UI.
