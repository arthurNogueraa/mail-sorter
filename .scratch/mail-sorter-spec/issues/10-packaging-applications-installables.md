# Packaging en applications installables (.dmg, .exe, Linux)

Type: research
Status: resolved
Blocked by: —

## Question

Pour une application faite d'un serveur web local, d'une UI web et d'un planificateur, quelles voies permettent de produire **à partir du même code** une image Docker et des applications installables `.dmg` (macOS), `.exe` (Windows) et un exécutable Linux (AppImage, .deb…) ? Options à comparer par stack : Tauri (avec un backend « sidecar »), Electron, Python figé (PyInstaller, Nuitka, Briefcase) avec ouverture dans le navigateur, Node/Bun/Deno compilés en binaire unique, NativePHP pour Laravel, et Go/Rust en binaire unique comme référence. Pour chacune : taille du livrable, build croisé possible ou machine/CI dédiée par OS, signature et notarisation macOS, SmartScreen sous Windows, mise à jour automatique, icône en barre de menus ou zone de notification, lancement à l'ouverture de session, emplacement des données utilisateur. Sortie : un comparatif sourcé, enregistré dans `research/10-packaging-applications-installables.md`.

## Answer

Détail et sources : [research/10-packaging-applications-installables.md](../research/10-packaging-applications-installables.md).

- **CI par OS obligatoire** : aucun `.dmg` signé sans runner macOS. Go, Deno et Bun compilent le binaire serveur pour les autres OS, mais pas l'installable signé.
- **Signature** :
  - macOS : Apple Developer Program à 99 $/an pour signer et notariser. Sans ça, l'utilisateur voit « app endommagée » ou doit passer par « Ouvrir quand même ».
  - Windows : un certificat n'évite plus l'avertissement SmartScreen, la réputation se construit avec les téléchargements. Azure Artifact Signing coûte à partir de 9,99 $/mois, ouvert aux particuliers seulement aux États-Unis et au Canada, et aux organisations de l'UE.
- **Tauri v2** apporte d'office l'icône de barre de menus, le lancement à l'ouverture de session sur les 3 OS, la mise à jour signée et les dossiers de données standard. Sa coquille pèse moins de 600 Ko, contre 121 à 159 Mo pour Electron.
- **Par stack** :
  - TypeScript : serveur compilé (Bun ou Deno) en sidecar Tauri v2.
  - Python : PyInstaller `--onedir` ou Nuitka en sidecar Tauri.
  - Laravel : NativePHP v2 seulement, la voie qui diverge le plus de Docker (Electron, SQLite imposé, planificateur actif seulement quand l'app est ouverte).
- **Écart minimal entre Docker et installable** : un binaire serveur TypeScript unique, à la fois point d'entrée Docker et sidecar Tauri, qui ne prend qu'un argument (le répertoire de données).
- **À valider par prototype** : notarisation d'un sidecar Bun ou Deno, arrêt propre, choix du port local, taille réelle avec les dépendances.
