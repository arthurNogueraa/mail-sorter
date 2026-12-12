# App installée (Tauri)

L'application installable est une coquille Tauri v2 (`apps/desktop`) qui lance le binaire `mail-sorter` (serveur de Krino) en
**sidecar** et affiche son interface. Le binaire est le même que celui de Docker.

## Fonctionnement

- Au lancement, la coquille choisit un **port libre sur 127.0.0.1** et génère un **jeton de session aléatoire**
  (32 octets). Elle lance le binaire avec `--data-dir <dossier de l'OS> --host 127.0.0.1 --port <port>
  --session-token-stdin` et lui écrit le jeton sur l'**entrée standard** : il n'apparaît jamais dans la liste
  des processus.
- La fenêtre ouvre une seule fois `/__desktop/session?token=…`. Le serveur y répond par un cookie `HttpOnly`
  et `SameSite=Strict`, puis le jeton est inutilisable. Toute requête sans ce cookie (ou sans le jeton en
  en-tête, pour la coquille) est refusée, de même que tout hôte autre que `127.0.0.1` ou `localhost`
  (protection contre le DNS rebinding). Il n'y a pas de compte admin : la session du système protège l'accès.
- La **clé maîtresse** est rangée dans le trousseau du système (Keychain, Credential Manager, Secret Service)
  via `Bun.secrets`. Si le trousseau est indisponible (Linux sans Secret Service), elle reste dans un fichier
  `600` du dossier de données, avec un avertissement dans les journaux.
- **Quitter** : la coquille demande l'arrêt au serveur (`POST /__desktop/shutdown`, avec le jeton). Le serveur
  laisse au plus 10 s à un Passage en cours, ferme SQLite et s'arrête. La coquille force l'arrêt seulement
  si le serveur n'est pas sorti au bout de 12 s. Cette méthode marche aussi sous Windows, qui n'a pas de SIGTERM.

## Vie en arrière-plan

- **Fermer la fenêtre** ne quitte pas l'app : elle reste dans la barre de menus (macOS) ou la zone de
  notification (Windows, Linux) et continue de trier. Une notification l'explique à la première fermeture.
  Un clic sur l'icône du Dock (macOS) ou sur l'icône de notification (clic gauche, Windows et Linux) rouvre
  la fenêtre.
- **Menu de l'icône** : état (« Dernier tri il y a 4 min · 12 emails rangés aujourd'hui », précédé de la
  pause éventuelle), Trier maintenant, Pause globale (1 h, jusqu'à demain, indéfiniment, Reprendre), Ouvrir,
  Quitter. L'icône prend une pastille rouge dès qu'une alerte est en cours (Boîte en pause, échecs répétés,
  emails abandonnés, budget).
- **Notifications système** : les alertes, au plus une par heure et par problème (même règle que le
  webhook), et le résumé quotidien s'il y a eu de l'activité.
- **Lancement à l'ouverture de session** : proposé une seule fois, dès qu'une Boîte est activée, puis
  réglable dans Réglages > Application. Le choix est enregistré par le serveur et appliqué au système par la
  coquille (plugin autostart de Tauri : LaunchAgent sous macOS, registre sous Windows, `.desktop` sous Linux).
- **Après une veille** : chaque Boîte qui a manqué des créneaux fait un seul Passage de reprise, puis
  reprend son rythme (règle du planificateur, la même qu'après un redémarrage).
- La coquille interroge le serveur toutes les 15 s (`/api/desktop/tray`, `/api/desktop/notifications`) avec
  le jeton en en-tête. Toute la logique est dans le serveur, testée par `bun test`.

## Trousseau et mises à jour (macOS)

Une app non signée par un certificat Developer ID change d'identité à chaque version. macOS demande donc,
après une mise à jour, l'autorisation de lire la clé du trousseau. Il faut répondre « Toujours autoriser ».
L'écran de démarrage le rappelle. Si l'accès est refusé alors que la clé est dans le trousseau, le serveur
**refuse de démarrer** avec un message clair. Il ne repart jamais d'une clé neuve, ce qui rendrait les secrets
illisibles. Signer l'app supprime cette demande (voir les Releases).

Dossier de données :

| OS | Dossier |
|---|---|
| macOS | `~/Library/Application Support/app.mail-sorter.desktop` |
| Windows | `%APPDATA%\app.mail-sorter.desktop` |
| Linux | `~/.local/share/app.mail-sorter.desktop` |

## Construire localement

```bash
scripts/build-desktop.sh app dmg   # macOS
scripts/build-desktop.sh nsis      # Windows (Git Bash)
scripts/build-desktop.sh appimage deb   # Linux
```

Prérequis : Bun, Rust et `cargo install tauri-cli --version ^2`. Sous Linux, il faut aussi les dépendances
WebKitGTK de Tauri. Les paquets se trouvent dans `apps/desktop/src-tauri/target/release/bundle/`.

## Test manuel : aucun processus orphelin

À faire sur chaque OS avant une Release :

1. Lancer l'app et attendre l'interface (assistant « Premiers pas »).
2. Vérifier que le serveur tourne et que le jeton n'apparaît pas :
   - macOS / Linux : `ps -axo pid,ppid,args | grep mail-sorter`, puis la commande `--session-token-stdin` sans
     jeton visible ;
   - Windows : `Get-CimInstance Win32_Process -Filter "name like 'mail-sorter%'" | Select ProcessId,CommandLine`.
3. Fermer la fenêtre : l'app reste dans la barre de menus (notification la première fois). Puis Quitter par le
   menu de l'icône (ou ⌘Q sous macOS).
4. Relancer la commande du point 2 : **aucun** processus `mail-sorter` ne doit rester.
5. Dans les journaux (console de lancement ou `Console.app`), la dernière ligne du serveur est « arrêt demandé
   par l'app reçu : arrêt propre ».

| OS | Date | Résultat |
|---|---|---|
| macOS 26 (arm64) | 2026-12-11 | ✅ `.app` 97 Mo et `.dmg` 42 Mo construits. Jeton absent de `ps`, clé créée dans le trousseau, arrêt propre en 1 s, aucun processus restant. Après une reconstruction, le serveur attend l'autorisation du trousseau (voir ci-dessus), et « Quitter » reste propre : aucun processus restant. |
| Windows | à faire | lors de la première Release (ticket 27) |
| Linux | à faire | lors de la première Release (ticket 27) |
