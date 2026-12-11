# Valider Bun : imapflow, bun:sqlite et sidecar Tauri notarisé

Type: prototype
Status: resolved
Blocked by: —

## Question

Le choix de Bun tient-il ? Prototype jetable : un binaire `bun build --compile` qui (1) se connecte avec imapflow à une vraie Boîte en TLS, liste les dossiers, crée un sous-dossier accentué et déplace un email ; (2) écrit dans un fichier SQLite via Drizzle et `bun:sqlite` ; (3) sert une page React embarquée via Hono ; (4) est embarqué en sidecar dans une app Tauri v2 sur macOS, non signée en v1 (signature ad hoc ; vérifier le parcours « Ouvrir quand même » et, si un compte Apple Developer est disponible, la notarisation et les entitlements JIT), qui s'arrête proprement à la fermeture ; (5) tourne dans une image Docker `debian:slim`. Mesurer la taille finale. Si un point bloque, basculer sur Node SEA (repli décidé dans [Choix de la stack et de l'architecture](07-choix-de-la-stack.md)). HITL : l'utilisateur fournit une Boîte de test ; la notarisation n'est testée que si un compte Apple Developer existe (voir [Signature et distribution](13-signature-et-distribution.md)).

## Answer

**Bun est validé** (2026-12-11). Pas de bascule sur Node SEA. Prototype jetable : [prototypes/bun-validation-PROTOTYPE/](../prototypes/bun-validation-PROTOTYPE/). Les identifiants de test sont dans `imap-test.local.json`, fichier local qui n'est pas destiné à être partagé.

| Volet | Résultat |
|---|---|
| Binaire `bun build --compile` (Bun 1.4.5) : Hono, React embarqué via import HTML, Drizzle + `bun:sqlite` | ✅ 87 Mo (macOS arm64), 106 Mo (Linux arm64 compilé depuis le Mac) |
| imapflow sous Bun, sur une vraie Boîte (Infomaniak, TLS 993) | ✅ connexion en ~240–360 ms ; capacités MOVE, UIDPLUS, CONDSTORE, SPECIAL-USE, IDLE ; création d'un dossier accentué `PROTOTYPE-mail-sorter/Été à trier` ; déplacement par UID avec correspondance COPYUID (51→1, 52→2) ; `PERMANENTFLAGS` contient `\*` (mots-clés personnalisés acceptés par ce serveur) |
| Image Docker `debian:bookworm-slim`, binaire en `ENTRYPOINT`, volume `/data` | ✅ SQLite écrite dans le volume ; `docker stop` → SIGTERM, arrêt propre, code 0 ; image 314 Mo (réductible) |
| Coquille Tauri v2 (tauri-cli 2.13) avec le binaire en sidecar | ✅ `.app` 100 Mo, `.dmg` 43 Mo, signature ad hoc ; lancée depuis le Finder, la webview affiche le serveur local, données dans `~/Library/Application Support/<identifiant>` ; aucun processus orphelin après « Quitter » |

**Enseignements pour la spec :**
- **Ne pas compter sur `SEARCH HEADER Message-ID`** : il a renvoyé vide sur Infomaniak, même pour un message qu'on venait de déposer. Le Cycle de traitement repère les nouveaux emails par UID et lit `Message-ID` dans l'enveloppe récupérée par FETCH, ce qui confirme le registre local décidé dans [Cycle de traitement d'une Boîte](06-cycle-de-traitement-boite.md).
- **`mailboxCreate` sur un dossier existant ne lève pas d'erreur** dans imapflow : la création de dossiers à la demande est idempotente.
- **Arrêt du sidecar** : Tauri le tue en SIGKILL, ce qui empêche une fermeture propre de SQLite. La vraie coquille enverra SIGTERM, ou appellera une route d'arrêt, avant de tuer en dernier recours.
- **Adresse d'écoute** : le prototype la passe par une variable d'environnement (`PROTO_HOST`). Le vrai binaire prendra un argument `--host`, conformément à la règle « aucun paramétrage par variable d'environnement ». Valeurs par défaut : `127.0.0.1` pour l'app installée, `0.0.0.0` pour Docker.
- **`.dmg` en local** : `hdiutil` échoue parfois (« Resource busy »). Sans incidence en CI.
- **Non testé** : le parcours Gatekeeper « Ouvrir quand même » sur un `.dmg` téléchargé, car une app construite localement n'est pas mise en quarantaine. Il sera vérifié lors de la première Release GitHub.
