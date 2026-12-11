# 25: App installée : coquille Tauri et sidecar

**What to build:** L'application installable embarque le binaire en sidecar et l'affiche dans sa fenêtre, sans login, protégée par un jeton de session. Référence : PRD §3.7, tickets de carte « Comportement de l'app installée » et « Valider Bun ».

**Blocked by:** 06 « UI de base et accès Docker »

**Status:** done

- [x] Tauri v2 lance le binaire avec un port libre sur 127.0.0.1, le dossier de données standard de l'OS et un jeton de session aléatoire
- [x] Toute requête sans le jeton est refusée ; la webview l'utilise de façon transparente
- [x] La clé maîtresse est stockée dans le trousseau système (Keychain, Credential Manager, Secret Service)
- [x] À la sortie, le sidecar reçoit SIGTERM et ferme SQLite proprement ; arrêt forcé seulement après délai
- [x] Aucun processus orphelin après « Quitter » (test manuel documenté sur les 3 OS ; fait sur macOS, Windows et Linux à la première Release)
- [x] Builds locaux `.app`/`.dmg` sur macOS

## Comments

- Coquille `apps/desktop/src-tauri` (Tauri v2, plugin shell), reprise du prototype validé avec ses enseignements : `--host 127.0.0.1` passé en argument, port libre choisi par le système, arrêt propre au lieu d'un SIGKILL.
- **Jeton par l'entrée standard** (`--session-token-stdin`), jamais dans la ligne de commande, qui est lisible par tout utilisateur local via `ps`. Vérifié sur l'app construite.
- La webview échange le jeton **une seule fois** contre un cookie `HttpOnly` et `SameSite=Strict`, d'une valeur différente du jeton. Rejouer l'adresse ne donne rien. La coquille utilise le jeton en en-tête pour demander l'arrêt. Seuls les hôtes `127.0.0.1`, `localhost` et `[::1]` sont acceptés (DNS rebinding).
- **Écart assumé** : la page HTML et les fichiers statiques de l'interface restent servis sans jeton. Ils sont servis par les routes natives de `Bun.serve` (bundle HTML), avant Hono, et ne contiennent aucune donnée. Toutes les API et `/__desktop/*` exigent le jeton. Une interface sans jeton ne peut donc rien lire ni modifier.
- Pas de compte admin dans l'app installée : l'étape « Compte » de l'assistant est faite d'office. Les opérations sensibles (sauvegarde, restauration, rotation de clé) ne redemandent pas de mot de passe, car c'est la session du système qui protège. L'UI masque déconnexion, double authentification et réglage du proxy.
- **Trousseau** : `Bun.secrets` est asynchrone, l'interface `KeyStore` synchrone. Plutôt qu'une refonte du coffre, la clé est lue au démarrage. Toute nouvelle clé passe par un fichier `master.key.pending` (600), écrit de façon synchrone et effacé dès que le trousseau confirme. Une clé en attente après un arrêt brutal est reprise au démarrage suivant. Une ancienne clé en fichier est déplacée dans le trousseau. Si le trousseau est indisponible, on se replie sur le fichier, avec un avertissement. Une entrée par dossier de données (empreinte du chemin).
- **Arrêt** : `POST /__desktop/shutdown`, puis le même arrêt propre que SIGTERM (10 s pour un Passage, fermeture de SQLite). La coquille attend 12 s avant de forcer l'arrêt. Cette méthode marche aussi sous Windows. Vérifié : arrêt en 1 s, aucun processus restant.
- Icône originale en SVG (`apps/desktop/assets/icon.svg`), déclinée par `cargo tauri icon`. Construction : `scripts/build-desktop.sh` (sidecar nommé selon le triplet Rust, puis `cargo tauri build`). `.app` de 97 Mo et `.dmg` de 42 Mo construits localement.
- Correctif au passage : les tests du binaire laissaient tourner des serveurs quand un test échouait en cours de route (4 orphelins trouvés). Tous les binaires lancés sont désormais suivis et arrêtés en fin de fichier.
- Tests : `keychain-key-store.test.ts` (faux trousseau : création, reprise après arrêt brutal, migration du fichier, indisponibilité), `desktop.test.ts` (jeton requis, usage unique, hôte refusé, opérations sensibles, arrêt), `launch-args`. Test du binaire en mode app installée **sous Linux uniquement** : sous macOS, il écrirait dans le trousseau réel. Il a été vérifié dans un conteneur Linux. Procédure manuelle sur les 3 OS dans `docs/app-installee.md`.
