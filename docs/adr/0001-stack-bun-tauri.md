---
status: accepted
---

# Un seul binaire Bun, servi par Docker ou embarqué dans Tauri

mail-sorter doit être livré à la fois en image Docker et en application installable (`.dmg`, `.exe`, exécutable Linux), avec tout le paramétrage fait dans l'application. Pour que les deux formes ne divergent jamais, le serveur entier (API Hono, UI React embarquée, Planification croner, SQLite via Drizzle, IMAP via imapflow, appels LLM) est écrit en TypeScript et compilé par `bun build --compile` en **un seul exécutable**. Ce binaire est l'`ENTRYPOINT` de l'image Docker et le sidecar d'une coquille Tauri v2, qui n'ajoute que les fonctions de bureau (icône de barre de menus, lancement à l'ouverture de session, mise à jour). Il ne reçoit qu'un paramètre au lancement : le répertoire de données. Tout tourne dans un seul processus, sans Redis ni Postgres, pour que l'app installée n'ait aucun service à embarquer.

## Considered Options

- **Python (FastAPI) figé avec PyInstaller ou Nuitka** : viable, mais IMAP moins outillé (repli MOVE à écrire) et deux langages entre front et back.
- **Laravel + NativePHP** : seule voie de bureau outillée côté PHP, mais elle embarque Electron, impose SQLite et `.env`, ne planifie que pendant que l'app est ouverte : la plus éloignée de la version Docker.
- **Electron** : 120 à 160 Mo par livrable contre moins de 600 Ko pour la coquille Tauri, et un lancement à l'ouverture de session absent sous Linux.
- **Vercel AI SDK** pour les appels LLM : écarté par choix (aucune dépendance Vercel). On utilise les SDK officiels `openai` et `@anthropic-ai/sdk` derrière une couche maison.

## Consequences

- Bun a été validé par prototype le 2026-12-11 : imapflow sur une vraie Boîte, binaire dans Docker et en sidecar Tauri. Node SEA reste le repli si un blocage apparaît plus tard ; le même code tournerait avec `node:sqlite` à la place de `bun:sqlite`.
- Il faut une CI par OS (runners macOS, Windows, Linux) : aucun `.dmg` signé ne se produit sans macOS.
- Les traitements longs (Comparaisons du Banc d'essai) partagent le processus et la file de tâches du tri des Boîtes ; ils doivent rester interruptibles et ne pas bloquer la Planification.
