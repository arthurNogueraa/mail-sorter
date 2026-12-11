# App installée (Tauri)

L'application installable est une coquille Tauri v2 (`apps/desktop`) qui lance le binaire mail-sorter en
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
3. Quitter par le menu de l'app (⌘Q sous macOS, fermeture sous Windows et Linux tant que la vie en arrière-plan
   du ticket 26 n'est pas en place).
4. Relancer la commande du point 2 : **aucun** processus `mail-sorter` ne doit rester.
5. Dans les journaux (console de lancement ou `Console.app`), la dernière ligne du serveur est « arrêt demandé
   par l'app reçu : arrêt propre ».

| OS | Date | Résultat |
|---|---|---|
| macOS 26 (arm64) | 2026-12-11 | ✅ `.app` 97 Mo et `.dmg` 42 Mo construits. Jeton absent de `ps`, clé créée dans le trousseau, arrêt propre en 1 s, aucun processus restant. |
| Windows | à faire | lors de la première Release (ticket 27) |
| Linux | à faire | lors de la première Release (ticket 27) |
