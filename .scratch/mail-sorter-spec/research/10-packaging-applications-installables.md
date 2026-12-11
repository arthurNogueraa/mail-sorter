# Packaging en applications installables (.dmg, .exe, Linux) à partir du même code que l'image Docker

Ticket : `issues/10-packaging-applications-installables.md`
Recherche faite le 2026-12-11. Sources primaires : docs officielles des outils, docs Apple et Microsoft, API GitHub (étoiles, dernières versions, tailles d'archives de release).

Convention : chaque affirmation est suivie de sa source entre crochets. Ce qui n'est pas sourcé et relève de mon raisonnement est marqué **(inférence)**. Les tailles mesurées sont celles des archives compressées publiées dans les releases GitHub officielles (relevé du 2026-12-11), pas celles d'un livrable final : c'est un plancher pour le runtime embarqué, pas une mesure d'application.

## TL;DR

- Le moyen le plus sûr de garder une seule base de code pour Docker et pour l'installable : **le serveur (API + UI web + planificateur) est un seul exécutable ou un seul processus**, lancé tel quel dans le conteneur et lancé par une coquille de bureau fine sur poste. La coquille gère seulement l'icône de barre de menus, le lancement à l'ouverture de session, la mise à jour et l'ouverture de l'UI (fenêtre webview ou navigateur). **(inférence)**
- **Aucune voie ne dispense d'une CI par OS** dès qu'on veut un `.dmg` signé : la signature de code macOS ne fonctionne que sur macOS [electron-builder multi-platform], et Tauri, PyInstaller et Briefcase demandent de construire sur chaque OS cible [Tauri GitHub pipeline ; PyInstaller usage ; Briefcase platforms]. Seuls Go, Deno et Bun compilent le binaire serveur en croisé, mais l'empaquetage `.dmg` signé et notarisé reste à faire sur un runner macOS.
- **macOS** : sans Developer ID (99 $/an) ni notarisation, Gatekeeper bloque l'app et l'utilisateur doit passer par Réglages > Confidentialité et sécurité > « Ouvrir quand même » [Apple Developer Program ; Apple support 102445]. La mise à jour automatique d'Electron et celle de NativePHP exigent une app signée [electron-builder auto-update ; NativePHP updating].
- **Windows** : signer ne supprime plus l'avertissement SmartScreen au premier téléchargement, même avec un certificat EV. La réputation s'accumule avec les téléchargements [Microsoft, SmartScreen reputation]. Azure Artifact Signing coûte à partir de 9,99 $/mois mais n'est ouvert aux **développeurs individuels qu'aux États-Unis et au Canada**. Les organisations de l'UE y ont accès [Microsoft, SmartScreen reputation ; Artifact Signing quickstart].
- **Recommandation** : un serveur compilé en binaire unique (Bun ou Deno si TypeScript, PyInstaller `--onedir` ou Nuitka si Python), empaqueté en sidecar dans **Tauri v2**. Tauri fournit l'icône de barre de menus, l'autostart, l'updater signé et les chemins de données standard [Tauri sidecar, tray, autostart, updater, path]. Le même binaire serveur est l'`ENTRYPOINT` de l'image Docker. Pour Laravel, NativePHP fonctionne mais embarque Electron. Il impose aussi SQLite et un `.env` copié dans le bundle [NativePHP installation, databases, env-files].

## Hypothèses d'architecture communes

L'application = serveur HTTP local + UI web servie par ce serveur + planificateur cron interne + SQLite. Sur poste, le planificateur ne tourne que tant que le processus vit. NativePHP le dit pour son scheduler, qui n'existe que pendant que l'app tourne. Les tâches manquées pendant ce temps sont sautées [NativePHP v1 queues/child-processes, via recherche]. Le constat vaut pour toutes les voies **(inférence)**. Pour un tri de mails en tâche de fond, l'icône de barre de menus (fermer la fenêtre sans quitter) et le lancement à l'ouverture de session ne sont donc pas des bonus. Ils conditionnent le fonctionnement.

Le paramétrage se fait dans l'app, donc les données (SQLite, secrets) doivent aller dans le répertoire de données utilisateur standard de chaque OS, et le binaire doit rester en lecture seule. Sur Docker, ce même répertoire devient un volume **(inférence)**.

## Socles transverses (valables pour toutes les voies)

### macOS : signature et notarisation

- Adhésion Apple Developer Program : **99 $ par an**. Distribuer hors Mac App Store passe par un certificat Developer ID et le processus de notarisation d'Apple [https://developer.apple.com/programs/].
- Depuis macOS 10.15, tout logiciel construit après le 1er juin 2019 et distribué avec Developer ID doit être notarisé [https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution].
- Avec un compte gratuit, on ne peut pas notariser : l'app « apparaîtra toujours comme non vérifiée » [https://v2.tauri.app/distribute/sign/macos/]. Le certificat « Developer ID Application » ne peut être créé que par l'Account Holder [idem].
- Sans signature, macOS peut afficher que l'app « est endommagée » au lancement après un téléchargement par navigateur [https://v2.tauri.app/distribute/sign/macos/ ; https://www.electronjs.org/docs/latest/tutorial/code-signing ; https://nativephp.com/docs/desktop/2/publishing/building].
- Sur Apple Silicon, le code arm64 non signé ne se charge pas. D'où la signature ad hoc (`-`) que font par défaut PyInstaller, `deno compile` et le flux Node SEA (`codesign --sign -`) [https://pyinstaller.org/en/stable/feature-notes.html ; https://docs.deno.com/runtime/reference/cli/compile/ ; https://nodejs.org/api/single-executable-applications.html]. La signature ad hoc n'évite pas l'approbation manuelle dans Confidentialité et sécurité [https://v2.tauri.app/distribute/sign/macos/].
- Contournement par l'utilisateur : ouvrir l'app une fois, puis Réglages Système > Confidentialité et sécurité > **Ouvrir quand même**. L'exception est ensuite mémorisée [https://support.apple.com/en-us/102445].
- La signature et la notarisation se font sur un Mac. « macOS Code Signing works only on macOS. […] Cannot be fixed. » [https://www.electron.build/docs/features/multi-platform-build].

### Windows : signature et SmartScreen

- SmartScreen regarde deux signaux : la réputation de l'éditeur (certificat) et celle du hash du fichier. Un binaire neuf, même signé, peut déclencher l'avertissement tant que la réputation manque [https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation].
- Si le fichier n'est pas signé, Windows affiche « Windows protected your PC » et l'utilisateur doit cliquer « Run anyway ». La réputation repart de zéro à chaque version [idem]. Un certificat auto-signé donne le même résultat [idem].
- « EV certificates no longer bypass SmartScreen » : payer un EV pour éviter SmartScreen n'est plus justifié [idem].
- Azure **Artifact Signing** (ex-Trusted Signing) : à partir de 9,99 $/mois, sans jeton matériel, compatible GitHub Actions [idem]. Un abonnement Azure payant est requis [https://learn.microsoft.com/en-us/azure/artifact-signing/faq]. Certificats Public Trust : organisations aux États-Unis, au Canada, dans l'UE, au Royaume-Uni, etc. ; **développeurs individuels : États-Unis ou Canada uniquement** [https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart]. La validation d'identité prend de 1 à 30 jours ouvrés [idem].
- Sur Windows 11, Smart App Control peut bloquer les exécutables non signés sans réputation positive [https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation].
- Le Microsoft Store supprime totalement l'avertissement [idem], mais c'est un autre canal de distribution.

### CI : GitHub Actions

- Runners standards : Linux x64/arm64 (`ubuntu-24.04`, `ubuntu-24.04-arm`), Windows x64/arm64 (`windows-latest`, `windows-11-arm`), macOS Intel (`macos-15-intel`) et arm64 (`macos-latest`). Ils sont **gratuits et illimités pour les dépôts publics**. Pour un dépôt privé, ils consomment le quota inclus puis sont facturés à la minute [https://docs.github.com/en/actions/reference/runners/github-hosted-runners].

### Lancement à l'ouverture de session et emplacements de données (natif OS)

- macOS : `SMAppService` (ServiceManagement, macOS 13+) contrôle les exécutables auxiliaires et les éléments de connexion [https://developer.apple.com/documentation/servicemanagement/smappservice].
- Linux : un fichier `.desktop` dans `$XDG_CONFIG_HOME/autostart` (par défaut `~/.config/autostart/`) est lancé au démarrage de la session de bureau [https://specifications.freedesktop.org/autostart/latest/].
- Répertoire de configuration ou de données utilisateur : `~/Library/Application Support` (macOS), `%AppData%` (Windows), `$XDG_CONFIG_HOME` ou `~/.config` (Linux) [Go `os.UserConfigDir`, https://pkg.go.dev/os#UserConfigDir]. Python `platformdirs` : `~/Library/Application Support/<App>`, `C:\Users\<User>\AppData\Local\<Auteur>\<App>`, `~/.local/share/<App>` [https://platformdirs.readthedocs.io/en/latest/platforms.html].

## Voie par voie

### 1. Tauri v2 avec backend en sidecar

- **Principe** : une coquille Rust qui utilise la webview du système. Elle n'embarque pas de moteur de navigateur, et une app Tauri minimale peut faire moins de 600 Ko [https://v2.tauri.app/start/]. Le serveur de l'app est un binaire externe déclaré dans `bundle.externalBin`. Il doit exister en une copie suffixée par triplet de cible (par exemple `my-sidecar-x86_64-unknown-linux-gnu`). On le lance avec `app.shell().sidecar(...)` après avoir accordé `shell:allow-execute` ou `shell:allow-spawn` dans les capabilities [https://v2.tauri.app/develop/sidecar/].
- **Taille** : coquille de moins de 600 Ko [https://v2.tauri.app/start/], plus le sidecar (voir la voie du serveur choisi). Sous Windows, le mode WebView2 par défaut (bootstrapper téléchargé) ajoute 0 Mo. Le mode bootstrapper embarqué ajoute environ 1,8 Mo, l'installeur hors ligne environ 127 Mo, la version fixe environ 180 Mo [https://v2.tauri.app/distribute/windows-installer/].
- **Formats** : `.app`/`.dmg` ; installeur Windows (MSI via WiX, ou NSIS `-setup.exe`) ; Linux `.deb`, `.rpm`, AppImage, Flatpak, Snap, AUR [https://v2.tauri.app/distribute/ ; https://v2.tauri.app/plugin/updater/].
- **Build croisé** : le workflow GitHub officiel utilise une matrice `macos-latest` (arm64 et Intel), `ubuntu-22.04` (+ `-arm`) et `windows-latest`, avec `tauri-apps/tauri-action` [https://v2.tauri.app/distribute/pipelines/github/]. Un `.msi` ne se crée que sur Windows. Le croisé vers NSIS depuis Linux ou macOS est « possible with caveats », à réserver au dernier recours, et il faut alors un outil de signature externe [https://v2.tauri.app/distribute/windows-installer/]. linuxdeploy ne sait pas produire en croisé des AppImage ARM [https://v2.tauri.app/distribute/appimage/, via recherche]. → **CI par OS**.
- **Signature macOS** : Developer ID et notarisation par variables d'environnement (certificat `.p12` en base64, clé API App Store Connect ou Apple ID) ; signature ad hoc possible avec `"signingIdentity": "-"` [https://v2.tauri.app/distribute/sign/macos/]. Le sidecar est dans le bundle et doit être signé avec lui **(inférence ; à vérifier au premier build notarisé)**.
- **Mise à jour** : plugin `updater`. La signature des mises à jour est obligatoire (« This cannot be disabled ») avec une paire de clés propre à Tauri. Les endpoints peuvent pointer vers un JSON statique (par exemple sur GitHub Releases). Artefacts : AppImage (Linux), `.app.tar.gz` (macOS), `.msi` ou `-setup.exe` (Windows) [https://v2.tauri.app/plugin/updater/]. Cette clé est indépendante de la signature Apple et Microsoft : l'updater fonctionne même sans certificat OS **(inférence à partir de la même page)**.
- **Barre de menus / zone de notification** : feature `tray-icon`, API Rust et JS. Sous Linux, les événements de clic ne sont pas émis, mais l'icône et son menu contextuel fonctionnent [https://v2.tauri.app/learn/system-tray/].
- **Lancement à l'ouverture de session** : plugin `autostart` (`enable`/`disable`/`isEnabled`), `MacosLauncher::LaunchAgent` sur macOS [https://v2.tauri.app/plugin/autostart/].
- **Données utilisateur** : `appDataDir` = `${dataDir}/${bundleIdentifier}`, soit `~/Library/Application Support/<id>`, `{FOLDERID_RoamingAppData}\<id>`, `$XDG_DATA_HOME` ou `~/.local/share/<id>` [https://v2.tauri.app/reference/javascript/api/namespacepath/]. Il faut passer ce chemin au sidecar en argument **(inférence)**. Les arguments autorisés se déclarent dans la capability [https://v2.tauri.app/develop/sidecar/].
- **Maturité** : dépôt `tauri-apps/tauri` sous Apache-2.0, environ 113 600 étoiles, commits quotidiens (dernier push le 2026-12-11) [API GitHub].

### 2. Electron (electron-builder ou Electron Forge)

- **Principe** : chaque app embarque Chromium et Node. Forge « bundles your app code together with the Electron binary » [https://www.electronjs.org/docs/latest/tutorial/tutorial-packaging]. Un serveur Node peut tourner dans un `utilityProcess`, un processus enfant avec Node.js, semblable à `child_process.fork` [https://www.electronjs.org/docs/latest/api/utility-process]. Le même code serveur TypeScript tourne donc dans Docker sous Node **(inférence)**.
- **Taille** : archives du runtime Electron v45.7.0 : 121 Mo (darwin-arm64), 124 Mo (linux-x64), 158,5 Mo (win32-x64), compressées [API GitHub, release electron v45.7.0]. C'est le plancher avant le code de l'app.
- **Build croisé** : « Don't expect that you can build an app for all platforms on one platform ». Docker et Wine permettent de construire Linux et Windows depuis un autre OS, sauf si l'app a des dépendances natives sans prebuild. La signature macOS ne se fait que sur macOS [https://www.electron.build/docs/features/multi-platform-build]. SQLite natif (par exemple `better-sqlite3`) est une dépendance native **(inférence)**. → **CI par OS** en pratique.
- **Signature** : Windows et macOS empêchent tous deux de lancer une app non signée sans étapes manuelles. Une app non signée ou signée ad hoc peut se comporter de façon incohérente avec `safeStorage` et `autoUpdater` [https://www.electronjs.org/docs/latest/tutorial/code-signing].
- **Mise à jour** : `electron-updater` prend en charge macOS (dmg + zip pour Squirrel.Mac), Windows NSIS, Linux AppImage, deb, rpm, pacman. Fournisseurs : GitHub Releases, S3, R2, serveur générique. « macOS application must be signed in order for auto updating to work » [https://www.electron.build/docs/features/auto-update/]. Depuis la v27, les manifestes de mise à jour sont signés en Ed25519 par défaut [https://www.electron.build/docs/features/signed-update-manifests/, via recherche].
- **Barre de menus** : API `Tray`. Sous Linux, elle utilise StatusNotifierItem avec repli sur `GtkStatusIcon`, et la sémantique du clic varie selon le bureau [https://www.electronjs.org/docs/latest/api/tray].
- **Ouverture de session** : `app.setLoginItemSettings`, **macOS et Windows seulement**. Sur macOS, l'app doit être signée et notarisée pour que ce soit fiable [https://www.electronjs.org/docs/latest/api/app]. Sous Linux, il faut écrire soi-même le `.desktop` d'autostart [freedesktop autostart].
- **Données** : `app.getPath('userData')` = `appData` + nom de l'app, soit `%APPDATA%`, `~/Library/Application Support`, `$XDG_CONFIG_HOME` ou `~/.config` [https://www.electronjs.org/docs/latest/api/app].
- **Maturité** : une version majeure toutes les 8 semaines, et seules les 3 dernières sont supportées [https://www.electronjs.org/docs/latest/tutorial/electron-timelines]. Cela impose des montées de version fréquentes. Electron (MIT) compte environ 124 400 étoiles, electron-builder (MIT) environ 14 700, tous deux actifs [API GitHub].

### 3. Python figé : PyInstaller, Nuitka, Briefcase (+ navigateur ou pywebview)

**PyInstaller**
- Il faut installer PyInstaller « on each platform and bundle your app separately on each » [https://pyinstaller.org/en/stable/usage.html]. → **CI par OS**.
- `--onedir` (par défaut) ou `--onefile`. En onefile, le programme est extrait dans un dossier temporaire `_MEIxxxxxx` à chaque lancement, ce qui ralentit le démarrage. Le dossier reste sur disque si le processus est tué [https://pyinstaller.org/en/stable/operating-mode.html]. Pour un `.app` macOS, la doc déconseille de combiner onefile et windowed [https://pyinstaller.org/en/stable/usage.html].
- macOS : signature ad hoc par défaut ; `--codesign-identity` active le hardened runtime, qui exige un certificat Apple ; `--target-arch universal2` est disponible. En onefile, les binaires embarqués ne peuvent pas être signés après coup [https://pyinstaller.org/en/stable/feature-notes.html ; https://pyinstaller.org/en/stable/usage.html]. UPX casse la signature [https://pyinstaller.org/en/stable/usage.html].
- Pas d'updater, de tray ni d'autostart fournis (absents de la doc consultée). Il faut les apporter : `pystray` pour l'icône, `platformdirs` pour les chemins. pystray exige d'appeler `run()` sur le thread principal sur macOS, et il existe `run_detached` pour cohabiter avec une autre boucle. Sous Linux, l'icône passe par appindicator, et le backend GTK peut ne rien afficher sous GNOME sans extension [https://pystray.readthedocs.io/en/latest/usage.html].
- Taille : aucun chiffre officiel. Il faut compter le runtime CPython plus les dépendances **(inférence : quelques dizaines de Mo, à mesurer sur le prototype)**.
- Maturité : environ 13 200 étoiles, v6.22.3 (septembre 2026), actif [API GitHub].

**Nuitka**
- Compile en C. Modes `--mode=standalone`, `onefile` et `app` (bundle `.app` sur macOS, `.desktop` sur Linux depuis la 4.2). `--macos-create-installer` produit un DMG [https://nuitka.net/user-documentation/user-manual.html].
- Licence : le compilateur est sous AGPLv3 avec une exception runtime. Les binaires produits ne sont pas soumis à l'AGPL [https://github.com/Nuitka/Nuitka/blob/develop/LICENSE-RUNTIME.txt ; https://nuitka.net/doc/download.html, via recherche]. Une version commerciale existe [manuel Nuitka].
- Build croisé : la doc ne le prévoit pas (aucune mention) → **CI par OS** **(inférence)**.

**Briefcase (BeeWare)**
- Produit un `.app` (en DMG, zip ou PKG), un MSI Windows et des paquets Linux [https://briefcase.beeware.org/en/stable/ ; https://briefcase.beeware.org/en/stable/reference/platforms/macOS/]. **Signe et notarise par défaut** sur macOS [idem, page macOS]. C'est l'outil Python le mieux intégré à la chaîne Apple.
- Les apps Windows ne se construisent que depuis un hôte Windows [https://briefcase.beeware.org/en/stable/reference/platforms/, via recherche]. → **CI par OS**.
- Maturité : v0.4.8 (2026-12-09), environ 3 400 étoiles, toujours en 0.x [API GitHub].

**pywebview** : fenêtre native qui affiche du HTML, sous licence BSD, s'intègre à PyInstaller, Nuitka et py2app, propose des menus natifs [https://pywebview.flowrl.com/]. Dernière version 6.2.1 (avril 2026), environ 6 200 étoiles [API GitHub]. Inutile si l'on ouvre simplement le navigateur par défaut.

**Variante « Python figé comme sidecar de Tauri »** : on garde FastAPI, et Tauri apporte l'updater, le tray et l'autostart. Le binaire PyInstaller `--onedir` doit alors être déclaré comme ressource plutôt que comme `externalBin` mono-fichier, ou bien on accepte `--onefile` et son extraction à chaque lancement **(inférence ; à valider par prototype)**.

### 4. Node, Bun, Deno compilés en binaire unique

**Node SEA**
- Stabilité « 1.1 – Active development ». Depuis Node 25.5, `node --build-sea sea-config.json` génère l'exécutable. Il accepte CommonJS ou ESM. `require`/`import` ne chargent que les modules intégrés, d'où la recommandation de bundler l'app en un seul fichier JS. Les addons natifs doivent être écrits sur disque puis chargés via `process.dlopen()`. La génération croisée est possible à condition de désactiver `useCodeCache` et `useSnapshot` [https://nodejs.org/api/single-executable-applications.html].
- Taille : c'est le binaire `node` complet. L'archive Node 24.24 fait 38 à 59 Mo selon l'OS, npm compris [https://nodejs.org/dist/latest-v24.x/].
- Sur macOS : `codesign --sign -`, puis une vraie signature Developer ID pour distribuer [https://nodejs.org/api/single-executable-applications.html].

**Bun (`bun build --compile`)**
- Compilation croisée via `--target` : `bun-linux-x64/arm64` (+ musl), `bun-windows-x64/arm64`, `bun-darwin-x64/arm64`. On peut embarquer des fichiers (`--asset`, `with { type: "file" }`). Un HTML importé côté serveur embarque tout le front, servi par `Bun.serve` [https://bun.com/docs/compiler/executables]. Pratique pour « serveur + UI web » en un seul fichier **(inférence)**.
- Les options d'icône et de métadonnées Windows **ne marchent pas en croisé**, sauf `--windows-hide-console` [idem]. `--trim` retire des parties du runtime. La doc admet que « Bun's binary is still way too big » [idem]. Archive bun v1.4.5 : 40 Mo (darwin-arm64) à 54 Mo (windows-x64) [API GitHub].
- `bun:sqlite` est intégré. Une base « embed » est en mémoire et ses changements sont perdus à la sortie [https://bun.com/docs/compiler/executables]. Il faut donc ouvrir une base dans le répertoire de données utilisateur **(inférence)**.

**Deno (`deno compile`)**
- « Deno supports cross compiling to all targets regardless of the host platform ». Cibles : Windows x64/arm64, macOS x64/arm64, Linux x64/arm64. `--include` embarque des fichiers, `--icon` fixe l'icône `.ico` sous Windows. Signature ad hoc par défaut sur macOS, `codesign` ou `signtool` ensuite. Le runtime embarqué est `denort`, allégé. `node_modules` est embarqué, et `--self-extracting` sert pour les addons natifs [https://docs.deno.com/runtime/reference/cli/compile/].
- Archive `denort` v2.9.9 : 30 à 36 Mo selon la cible [API GitHub].

**Pour les trois** : rien n'est prévu pour le tray, l'autostart, l'updater ni le `.dmg`. Ils produisent un exécutable, pas une app de bureau **(inférence)**. Ils font d'excellents sidecars Tauri, et le même binaire sert d'`ENTRYPOINT` Docker. Maturité : Bun environ 97 400 étoiles, Deno (MIT) environ 109 200, tous deux en releases fréquentes [API GitHub].

### 5. NativePHP (Laravel)

- **Principe** : NativePHP Desktop v2 utilise **Electron** comme runtime et fournit un runtime PHP statique (via Static PHP CLI). Prérequis : PHP 8.3+, Laravel 11+, Node 22+ ; cibles Windows 10+, macOS 12+ et Linux [https://nativephp.com/docs/desktop/2/getting-started/installation ; https://nativephp.com/docs/desktop/2/getting-started/introduction].
- **Taille** : Electron + PHP statique + l'app (voir la voie 2). Pas de chiffre officiel **(inférence : au moins la taille d'Electron, soit plus de 120 Mo compressés)**.
- **Build** : `php artisan native:build [mac|win|linux]`. « Cross-compilation is not supported on all platforms ». Construire pour Windows depuis Linux demande Wine. La doc recommande de construire et tester sur chaque plateforme [https://nativephp.com/docs/desktop/2/publishing/building]. Comme la signature macOS ne se fait que sur macOS (Electron) → **CI par OS**.
- **Signature** : suit Electron. Sans notarisation, les autres Macs peuvent dire l'app endommagée. Windows est signé via Azure Trusted Signing (recommandé) ou signtool [idem].
- **Mise à jour** : updater intégré (GitHub Releases, S3, DigitalOcean Spaces), réservé aux apps signées sur macOS [https://nativephp.com/docs/desktop/2/publishing/updating].
- **Barre de menus** : `MenuBar::create()`, qui masque l'icône du Dock par défaut, ou `onlyShowContextMenu()` [https://nativephp.com/docs/desktop/2/the-basics/menu-bar].
- **Ouverture de session** : `App::openAtLogin(true)`, **macOS et Windows seulement** [https://nativephp.com/docs/desktop/2/the-basics/application].
- **Données** : **SQLite uniquement** « out of the box », stocké dans le répertoire `appdata`. Les migrations tournent à chaque démarrage [https://nativephp.com/docs/desktop/2/digging-deeper/databases]. Le `.env` est **copié dans le bundle**. Il ne faut pas y mettre de secrets, et `cleanup_env_keys` sert à retirer des clés [https://nativephp.com/docs/desktop/2/getting-started/env-files]. Ce n'est pas bloquant ici puisque tout le paramétrage se fait dans l'app.
- **Planificateur et queues** : un worker de queue par défaut, lancé en processus enfant [https://nativephp.com/docs/desktop/2/digging-deeper/queues]. Le scheduler Laravel tourne chaque minute mais seulement tant que l'app tourne [NativePHP v1 docs, via recherche].
- **Maturité** : dépôt `NativePHP/desktop` (MIT), v2.6.0 (2026-12-05), environ 460 étoiles. L'ancien `NativePHP/laravel` (v1, environ 3 900 étoiles) est **archivé** [API GitHub]. Projet jeune, en v2 après une réorganisation.

### 6. Référence : Go ou Rust en binaire unique

- **Go** : GOOS et GOARCH désignent la cible, donc « you are always cross-compiling ». darwin, windows et linux sont pris en charge en amd64 et arm64 [https://go.dev/doc/install/source]. `os.UserConfigDir` donne les chemins standards [https://pkg.go.dev/os#UserConfigDir]. Mais l'icône de barre de menus (`fyne-io/systray`) **exige cgo** et, sur macOS, un bundle `.app`. Sous Linux elle passe par D-Bus (StatusNotifierItem) sans GTK [https://github.com/fyne-io/systray]. cgo complique le build croisé **(inférence)**. Wails (MIT, v3.1.0, environ 37 300 étoiles) est l'équivalent de Tauri côté Go [API GitHub].
- **Rust** : la crate `tray-icon`, celle qu'utilise Tauri, demande GTK et libappindicator sous Linux. Sur macOS, l'icône se crée sur le thread principal avec une boucle d'événements active [https://docs.rs/tray-icon/latest/tray_icon/].
- Taille et démarrage : les meilleurs de la liste, sans runtime embarqué **(inférence)**. Mais les deux langages sont hors des stacks candidates, et la signature et l'empaquetage `.dmg` restent à faire sur macOS.

## Tableau comparatif

| Voie | Plancher de taille (runtime, compressé) | Build croisé | Signature/notarisation macOS intégrée | Updater intégré | Tray | Autostart | Données utilisateur | Maturité |
|---|---|---|---|---|---|---|---|---|
| Tauri v2 + sidecar | < 600 Ko + sidecar [Tauri start] | Non (MSI Windows seulement ; NSIS croisé « dernier recours ») → CI par OS [Tauri win installer, GH pipeline] | Oui (env. CI) [Tauri sign macOS] | Oui, signature obligatoire [Tauri updater] | Oui (Linux : pas d'événements de clic) [Tauri tray] | Oui, 3 OS [Tauri autostart] | `appDataDir` [Tauri path] | Très active, Apache-2.0 |
| Electron + electron-builder | 121–159 Mo [release v45.7.0] | Partiel (Docker/Wine), pas de signature macOS hors macOS [eb multi-platform] | Oui (sur macOS) | Oui, app signée requise sur macOS [eb auto-update] | Oui [Electron Tray] | macOS/Windows seulement [Electron app] | `userData` [Electron app] | Très active ; 3 majeures supportées [timelines] |
| PyInstaller / Nuitka / Briefcase | CPython + deps (non chiffré) | Non → CI par OS [PyInstaller usage ; Briefcase platforms] | ad hoc par défaut (PyInstaller) ; Briefcase signe et notarise par défaut | Non | Via pystray | À coder | Via platformdirs | PyInstaller mûr ; Briefcase en 0.x |
| Node SEA | 38–59 Mo [nodejs.org] | Oui (sans snapshot ni code cache) [Node SEA] | Non (codesign manuel) | Non | Non | Non | À coder | Stabilité 1.1 |
| Bun `--compile` | 40–54 Mo [release bun 1.4.5] | Oui (icône Windows non) [Bun executables] | Non (codesign manuel) | Non | Non | Non | À coder | Actif |
| Deno `compile` | 30–36 Mo [release denort 2.9.9] | Oui, toutes cibles [deno compile] | ad hoc par défaut | Non | Non | Non | À coder | Actif, MIT |
| NativePHP | Electron + PHP statique | Partiel → CI par OS [NativePHP building] | Via Electron | Oui, app signée sur macOS [NativePHP updating] | `MenuBar` | macOS/Windows [NativePHP application] | `appdata`, SQLite seul | Jeune (v2, v1 archivée) |
| Go / Rust | Binaire natif | Go : oui (sauf cgo) [go.dev] | Non | Non | Via systray (cgo) / tray-icon | À coder | `os.UserConfigDir` | Référence |

## Recommandation par stack candidate

### TypeScript / Node
**Serveur compilé avec `bun build --compile` (ou `deno compile`), en sidecar Tauri v2.** Le même binaire Linux devient l'`ENTRYPOINT` de l'image Docker, et c'est le même fichier `.ts` qui produit les deux. Bun embarque le front HTML et a SQLite intégré [Bun executables]. Deno compile en croisé toutes les cibles depuis un seul runner [deno compile]. Tauri apporte tray, autostart, updater signé et chemins standards [Tauri]. Repli si l'on veut une seule techno JS : Electron avec le serveur dans un `utilityProcess`. Il en coûte plus de 120 Mo, une montée de version toutes les 8 semaines et un autostart absent sous Linux [Electron timelines ; Electron app].

### Python / FastAPI
**FastAPI figé avec PyInstaller (`--onedir`) ou Nuitka (`--mode=standalone`), en sidecar Tauri v2.** Dans Docker, inutile de figer : `python:3.x-slim` + `uvicorn` sur le même code **(inférence)**. L'écart Docker/poste est alors limité à l'étape de gel. Ce sont alors deux artefacts construits depuis le même code, et non le même binaire. Alternative tout-Python : PyInstaller + pywebview + pystray, mais l'updater et l'autostart restent à écrire. Briefcase est le meilleur pour signer et notariser automatiquement sur macOS [Briefcase macOS], mais il est encore en 0.x et pensé pour des apps GUI.

### Laravel / PHP
**NativePHP Desktop v2** est la seule voie outillée. Il apporte Electron (taille, cycle de mises à jour), SQLite obligatoire, un scheduler lié à la vie de l'app et un autostart limité à macOS et Windows [NativePHP installation, databases, application]. La version Docker classique (php-fpm/nginx ou FrankenPHP, plus un cron qui lance `schedule:run`) diverge de la version de bureau sur l'exécution du scheduler et des queues **(inférence)**. C'est la stack où l'écart entre Docker et installable est le plus grand.

## Combinaison qui minimise l'écart Docker ↔ installable

**TypeScript, serveur unique compilé en binaire (Bun ou Deno), en sidecar d'une coquille Tauri v2.**

1. **Un seul artefact serveur** : le binaire Linux produit par `bun build --compile --target=bun-linux-x64` ou `deno compile --target x86_64-unknown-linux-gnu` est copié dans une image `FROM debian:slim` ou `distroless`. Les binaires macOS et Windows, compilés depuis le même commit, sont les sidecars Tauri [Bun executables ; deno compile ; Tauri sidecar]. Il n'y a donc pas de bifurcation de code entre les deux distributions **(inférence)**.
2. **Le serveur ne sait pas s'il est en conteneur ou sur poste.** Il reçoit un seul paramètre de lancement, le répertoire de données (argument CLI). Tauri le fixe à `appDataDir`, Docker à un volume [Tauri path]. Ce n'est pas une variable d'environnement de configuration métier, ce qui respecte la règle « tout le paramétrage dans l'app » **(inférence)**.
3. **Tout ce qui est propre au bureau reste dans la coquille Tauri** (tray, autostart, updater, fenêtre webview), à quelques dizaines de lignes de Rust ou de configuration [Tauri tray, autostart, updater]. L'UI web est servie par le serveur dans les deux cas, et la webview Tauri pointe sur `http://127.0.0.1:<port>` **(inférence)**.
4. **CI** : une matrice GitHub Actions `macos-latest` + `windows-latest` + `ubuntu-24.04` avec `tauri-action`, plus un job Docker [Tauri GH pipeline ; GitHub runners]. C'est gratuit si le dépôt est public [GitHub runners].
5. **Budget signature** : 99 $/an Apple (indispensable pour éviter « app endommagée » et l'« Ouvrir quand même ») [Apple Developer Program ; Apple support 102445]. Windows : Artifact Signing à 9,99 $/mois si une structure juridique éligible existe. Pour un développeur individuel hors États-Unis et Canada, il faut un certificat OV classique ou accepter l'avertissement SmartScreen avec une documentation « Informations complémentaires → Exécuter quand même » [SmartScreen reputation ; Artifact Signing quickstart]. L'updater Tauri a sa propre clé et ne dépend pas de ces certificats [Tauri updater].

## Questions ouvertes (à trancher par prototype)

- Signature et notarisation d'un sidecar Bun ou Deno dans un `.app` Tauri : le hardened runtime demande-t-il des entitlements JIT ? La doc Bun mentionne un `entitlements.plist` pour le JIT [Bun executables].
- Arrêt propre du sidecar à la fermeture de Tauri ou au moment d'une mise à jour, pour ne pas laisser de processus serveur orphelin. NativePHP a dû corriger ce problème pour son scheduler [NativePHP, septembre 2025, via recherche].
- Port local : port fixe ou port choisi dynamiquement et transmis à la webview ; protection contre l'accès d'autres processus locaux (lien avec le ticket 08 sur les secrets).
- Taille réelle d'un sidecar Bun ou Deno avec les dépendances IMAP et LLM, à mesurer.
- Linux : quel format privilégier entre AppImage (seul format mis à jour par l'updater Tauri) et `.deb` [Tauri updater].
