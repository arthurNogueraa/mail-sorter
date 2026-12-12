# Journal des décisions

Ce fichier liste chaque choix de conception ou de technique fait pendant l'implémentation, avec sa raison. Les décisions de produit, prises avant le code, se trouvent dans la carte (`.scratch/mail-sorter-spec/map.md`) et dans le [PRD](spec/PRD.md). Les choix structurants ont aussi leur ADR dans `docs/adr/`. Le détail de chaque ticket est dans la section « Comments » de `.scratch/mail-sorter-v1/issues/`.

Depuis le 2026-12-11, à la demande de l'utilisateur, les choix d'implémentation sont faits sans validation préalable, en privilégiant la sécurité puis la maintenabilité. Ils sont tous consignés ici.

## Socle (tickets 01 à 03)

| Choix | Raison |
|---|---|
| Monorepo Bun workspaces (`packages/core`, `apps/server`, `apps/web`, `apps/desktop`) et règle Biome qui interdit `hono`, `node:http(s)` et `react` dans `core` | Domaine testable sans HTTP. La frontière est vérifiée par la CI, pas seulement par convention. |
| Un seul binaire `bun build --compile`, avec pour seuls arguments `--data-dir`, `--host` et `--port` | Docker et l'app installée partagent le même artefact. Tout le reste se règle dans l'application (ADR 0001). |
| Migrateur maison sur du SQL généré par Drizzle Kit et embarqué | Le migrateur Drizzle lit un dossier sur disque, ce qui ne convient pas à un binaire unique. Le nôtre ajoute la copie préalable, la transaction unique et le refus d'une base plus récente. |
| Copie `VACUUM INTO` avant chaque migration (3 copies gardées), et `restore-before-upgrade` | Revenir en arrière ne doit jamais faire perdre de données, et il n'y a pas de migrations descendantes à maintenir. |
| Secrets en AES-256-GCM, avec une clé maîtresse hors de la base (fichier `600`, trousseau plus tard) et une empreinte HMAC de la clé en base | Une base copiée seule ne révèle rien. Une clé perdue se détecte au démarrage, sans plantage, et les secrets passent « à ressaisir ». |
| Rotation de clé transactionnelle, avec écriture de la clé en dernier | Si l'écriture de la clé échoue, rien ne change : pas d'état intermédiaire illisible. |

## Fournisseurs, Boîtes, accès (tickets 04 à 07)

| Choix | Raison |
|---|---|
| Classement des modèles dans `core` (décision, exclu ou à tester), avec exclusion par nom pour les API sans métadonnées | Seuls les modèles de décision sont proposés (demande utilisateur). Un modèle inconnu doit d'abord réussir un test de sortie structurée. |
| SDK officiels `openai` et `@anthropic-ai/sdk`, testés contre un faux serveur HTTP | Aucune dépendance Vercel (demande utilisateur). On teste le vrai SDK et pas un mock. |
| TLS obligatoire. Un certificat non reconnu est accepté seulement s'il est **épinglé**, et l'empreinte est vérifiée pendant la poignée de main (`ca` + `checkServerIdentity`) | Le mot de passe n'est jamais envoyé à un serveur non vérifié. `rejectUnauthorized: false` est exclu. |
| STARTTLS : une sonde vérifie l'annonce de STARTTLS avant toute authentification | Jamais de mot de passe en clair. |
| Code de configuration à usage unique, regénéré à chaque démarrage tant qu'aucun compte n'existe | Un code ancien qui traîne dans des logs ne doit pas permettre de prendre l'instance. |
| Argon2id (`Bun.password`), jeton de session stocké haché, cookie `HttpOnly` et `SameSite=Lax`, `Secure` en HTTPS | Pratiques standard. Un vol de la base ne donne aucune session utilisable. |
| En-têtes `X-Forwarded-*` ignorés tant que le proxy n'est pas déclaré de confiance | Évite l'usurpation d'IP (contournement de la limitation) et un faux HTTPS. |
| Limitation des tentatives à 5 échecs en 15 min, par client, sur la connexion et sur le code de configuration | Freine la force brute sur les deux points d'entrée publics. |
| TOTP maison (RFC 6238, tolérance de ±1 pas), vérifié contre les vecteurs officiels | Code minimal, sans dépendance supplémentaire. |
| UI bundlée par le bundler HTML de Bun, sans Vite | Pas d'étape de build séparée : le binaire embarque tout (choix utilisateur). |
| Navigation par ancre d'URL, sans bibliothèque de routage | Le serveur n'a qu'une route à servir, et l'écran se garde au rechargement. |

## Décision et rangement (tickets 08 à 10)

| Choix | Raison |
|---|---|
| Masquage : le domaine des e-mails est conservé (`[EMAIL_1]@acme.io`) | C'est un indice de classement essentiel, qui identifie peu la personne. |
| Schéma de sortie aplati, une propriété requise par Catégorie, `additionalProperties: false`, validation zod côté client | Le même schéma passe chez tous les Fournisseurs, et une réponse invalide est rejetée, jamais interprétée. |
| Anthropic : sortie structurée par appel d'outil forcé | C'est le mécanisme natif et fiable de l'API Anthropic. |
| Une descendante retenue écarte tous ses ancêtres | L'arbre peut avoir plus de deux niveaux. |
| Gabarit hérité de l'ancêtre le plus proche, avec `{categorie}` = chemin complet | Validé avec l'utilisateur. Un seul gabarit suffit pour toute une branche. |
| L'Action est une liste de segments. Le séparateur de la Boîte est remplacé par `_` à l'intérieur d'un segment | Un domaine `edf.fr` ne crée pas de sous-dossier sur un serveur dont le séparateur est `.`. |
| Contenu de Profil normalisé à l'enregistrement (Stratégie par défaut ajoutée), avec Versions immuables | Les anciens Profils restent lisibles, et chaque décision désigne une Version exacte. |
| L'identifiant de Catégorie suit son nom tant qu'elle n'a jamais été enregistrée, puis reste fixe | Identifiants lisibles, sans casser les Jeux de données qui y font référence. |
| Glisser-déposer avec dnd-kit, à la souris et au clavier | Choix utilisateur. Le capteur clavier assure l'accessibilité. |

## Tri automatique (tickets 11 à 14)

| Choix | Raison |
|---|---|
| Point de départ par Dossier surveillé (UIDNEXT) et registre par Message-ID, ou empreinte à défaut | Seuls les nouveaux emails sont traités, une seule fois, même s'ils sont copiés dans un autre dossier. |
| `SEARCH UID n:*` puis `FETCH`, jamais `SEARCH HEADER` | `SEARCH HEADER` n'est pas fiable partout (constaté sur Infomaniak). |
| UIDVALIDITY changée : nouveau point de départ et événement journalisé | Le registre empêche tout retraitement ; on évite de reparcourir un gros dossier. |
| Boucle de tick (15 s, réglable dans l'app) + croner pour les calculs | Testable avec une horloge simulée et robuste à la mise en veille (choix utilisateur). |
| Plusieurs créneaux manqués ne donnent qu'un seul Passage, et un créneau tombé pendant un Passage est sauté et tracé | Pas de rafale de Passages au réveil, et une seule connexion IMAP par Boîte. |
| Le Passage manuel, l'Annulation et l'application des décisions simulées passent par la file de la Boîte | Jamais deux connexions simultanées sur une même Boîte. |
| Arrêt : jusqu'à 10 s d'attente pour finir un Passage, puis la tâche est marquée interrompue au redémarrage | Arrêt propre sans bloquer indéfiniment un `docker stop`. |
| L'exécuteur d'Actions agit sur le dossier déjà verrouillé par l'appelant | Reprendre le verrou bloquerait imapflow. |
| Repli COPY + UID EXPUNGE délégué à imapflow, sans test (GreenMail annonce MOVE) | Le repli est vérifié dans le code d'imapflow. Il faudrait un second serveur IMAP pour le tester (choix utilisateur). |
| L'Action appliquée après la simulation est celle **enregistrée**, pas recalculée | Une nouvelle Version de Profil ne change pas une décision déjà prise. |
| Message envoyé au modèle conservé avec la décision, puis purgé avec le journal | Le détail montre exactement ce qu'a vu le modèle, déjà masqué si l'option est active (choix utilisateur). |
| UID de destination (COPYUID) enregistré lors du déplacement, puis vérification de la clé avant l'Annulation | Annulation rapide, sans recherche, et refusée si l'email a été déplacé entre-temps. |
| Une décision annulée reste dans le registre « déjà traité » | L'email revenu dans un Dossier surveillé n'est jamais retraité. |
| Rétention du journal : 90 jours par défaut, réglable de 7 à 3650 jours, purge à chaque tick. Le registre n'est jamais purgé | La purge limite la croissance de la base et des données personnelles, sans risque de retraitement. |
| Le tableau de bord compte « aujourd'hui » depuis minuit dans le fuseau réglé, et se rafraîchit toutes les 30 s | Des compteurs justes pour l'admin, et un affichage à jour pendant que le tri tourne. |

## Robustesse (ticket 15)

| Choix | Raison |
|---|---|
| Erreurs classées passagères (408, 409, 429, 5xx, réseau) ou définitives (autres codes, réponse non conforme) | Une surcharge ne doit pas faire abandonner un email, et une erreur définitive ne doit pas être réessayée indéfiniment. |
| Erreur passagère : le Passage s'arrête et l'email n'est pas consommé. Attente exponentielle de 30 s à 15 min, au moins `Retry-After`, puis pause après 5 échecs consécutifs | Pas de martèlement d'un serveur surchargé, et pas de blocage du compte par le fournisseur. La pause rend la panne visible au lieu de la cacher. |
| Erreur définitive : 4 essais au total (le premier + 3 réessais en début de Passage), puis « abandonné » | Respecte le PRD. Les réessais passent avant les nouveaux emails pour ne pas laisser traîner un échec. |
| Identifiants refusés ou certificat changé : pause immédiate, levée dès qu'un paramètre de connexion est modifié | Réessayer un mauvais mot de passe peut faire verrouiller le compte. Corriger le mot de passe suffit à reprendre, sans étape en plus. |
| Limiteur en mémoire par Fournisseur (fenêtre glissante + sémaphore), appliqué dans `ProviderService` | Un seul point de passage pour toutes les tâches. Il n'y a qu'un processus, donc pas besoin d'un état partagé en base. |
| Fournisseur « local » détecté par l'adresse (localhost, `.local`, nom sans point, plages privées) : 1 appel simultané | Un modèle local sert un appel à la fois. Les valeurs restent réglables dans l'application. |
| Écran « À surveiller » qui regroupe Boîtes en pause et emails en échec | Un seul endroit pour ce qui demande une action de l'admin. |

## Rattrapage (ticket 16)

| Choix | Raison |
|---|---|
| Liste des emails figée au lancement (dossier, UIDVALIDITY, UID) et position enregistrée après chaque email | La reprise après un arrêt est exacte. Une UIDVALIDITY changée fait sauter les emails concernés au lieu de traiter d'autres emails. |
| `SEARCH SINCE` limité aux UID antérieurs au point de départ | Le Rattrapage et les Passages ne se recouvrent pas. `SEARCH SINCE` est une recherche IMAP de base, fiable partout (contrairement à `SEARCH HEADER`). |
| Du plus récent au plus ancien | Le plus utile est trié en premier, même si l'admin annule en route. |
| Lots = tâches de la file de la Boîte ; un lot en file cède sa place à un Passage planifié | Une seule connexion IMAP par Boîte, et le tri courant n'est jamais retardé par l'historique. |
| Estimation en jetons, coût en euros reporté au ticket 17 | Les tarifs des modèles n'existent pas encore dans l'application. Les jetons donnent déjà un ordre de grandeur. |

## Coûts et budgets (ticket 17)

| Choix | Raison |
|---|---|
| Comptage dans le client fourni par `ProviderService`, avec imputation Boîte et Profil | Un seul point de passage pour tous les appels, comme pour le limiteur de débit. |
| Coût annoncé par le Fournisseur, sinon jetons × table de prix, sinon **inconnu** (jamais 0) | Le coût réel d'OpenRouter est exact. Un coût manquant doit se voir, pas passer pour gratuit. |
| Dollars, sans conversion | C'est la monnaie de facturation des Fournisseurs. Une conversion ajouterait une source de change et une marge d'erreur. |
| Suspension à 100 % calculée à chaque Passage (dépense du mois ≥ budget), sans état stocké | Pas d'état à resynchroniser : la reprise au mois suivant ou après une hausse du budget est automatique. |
| Créneau sauté et tracé plutôt que tâche en échec quand le budget est atteint | Le journal des tâches reste lisible. Ce n'est pas une panne. |
| Appels gardés 400 jours | Pas de donnée personnelle. Permet de comparer avec le même mois de l'année précédente. |

## Alertes, webhook, logs (ticket 18)

| Choix | Raison |
|---|---|
| Webhook JSON générique avec un champ `text`, sans SMTP | Une seule intégration qui se branche partout (n8n, messageries…), sans serveur mail à configurer. |
| URL du webhook dans le coffre chiffré, seule l'origine est affichée | L'URL contient souvent un jeton qui donne le droit d'écrire. |
| http(s) seulement, délai de 10 s, aucune redirection suivie | Limite les surprises : pas d'autre protocole, pas de requête bloquée, pas de renvoi vers une autre cible. |
| Au plus un envoi par heure et par problème, délai compté même en cas d'échec d'envoi | Pas de rafale si un problème dure, ni si le webhook est en panne. |
| Résumé envoyé seulement s'il y a eu de l'activité, une fois par jour après l'heure réglée | Pas de bruit les jours calmes. Si l'app était éteinte à 18 h, le résumé part au redémarrage le même jour. |
| Logs texte par défaut, `--log-format json` en option (seul argument ajouté à la ligne de commande), niveau réglé dans l'app | Le format dépend de l'hébergement (collecteur de logs) et doit s'appliquer dès le démarrage. Le niveau, lui, se change sans redémarrage. |
| Masquage par nom de champ dans le logger | Filet de sécurité contre une fuite de secret ou de contenu d'email, en plus de la règle « identifiants et comptes seulement ». |

## Premier lancement (ticket 19)

| Choix | Raison |
|---|---|
| Avancement de l'assistant déduit des données, seuls « sauté » et « fermé » sont stockés | Aucun état à resynchroniser : l'assistant reste juste même si l'admin passe par les écrans normaux. |
| Réutilisation des formulaires Fournisseur et Boîte | Un seul code à maintenir. Les tests de connexion et la confiance dans le certificat restent identiques. |
| Modèles de Profil avec masquage activé par défaut | Par prudence pour un nouvel utilisateur : les données personnelles ne partent pas au Fournisseur tant qu'il n'en a pas décidé autrement. |
| « Important » laissée en place dans tous les modèles | Un email urgent ne doit jamais disparaître dans un dossier. |
| Activation toujours en Mode simulation depuis l'assistant | Rien n'est déplacé avant que l'admin ait vu les décisions. |

## Export et import des Profils (ticket 20)

| Choix | Raison |
|---|---|
| Schéma zod unique dans `core`, JSON Schema publié qui en est généré, avec un test de synchronisation | Une seule source de vérité. Le fichier publié ne peut pas dériver en silence. |
| `Bun.YAML` plutôt qu'une bibliothèque YAML | Déjà dans le runtime : pas de dépendance de plus à maintenir ni à auditer. |
| Import soumis aux mêmes contrôles qu'une saisie, modèle compris | Un fichier venu d'ailleurs ne contourne aucune règle (par exemple, un modèle qui n'est pas de décision). |
| Conflit de nom : nouvelle Version par défaut, ou nouveau Profil « (importé) », jamais d'écrasement | Les Versions sont immuables. Le cas courant est la mise à jour d'un Profil partagé. |
| Chaîne de migrations pas à pas, refus des formats plus récents | Les fichiers anciens restent lisibles. Un fichier trop récent n'est jamais mal interprété. |

## Sauvegarde complète (ticket 21)

| Choix | Raison |
|---|---|
| scrypt (paramètres OWASP) + AES-256-GCM, en-tête authentifié, paramètres bornés à la lecture | Primitives standard, dans `node:crypto`. Toute altération est détectée. Un fichier piégé ne peut pas épuiser la mémoire. |
| Secrets en clair uniquement dans le contenu chiffré, re-chiffrés à la restauration par la clé locale | La clé maîtresse ne quitte jamais sa machine. Le fichier se restaure n'importe où avec la seule phrase de passe. |
| Ni sessions ni secrets chiffrés localement dans la copie de base | Une session ne doit pas survivre à un changement d'installation. Les secrets chiffrés seraient illisibles ailleurs. |
| Restauration en place dans une transaction, après migration de la copie | Pas de redémarrage nécessaire (Docker comme app installée), et rien n'est modifié en cas d'échec. |
| Ré-authentification (mot de passe + TOTP) pour exporter, restaurer et faire tourner la clé | Une session volée ne suffit pas à exfiltrer tous les secrets ni à remplacer l'installation. |
| Restauration possible depuis l'écran de premier lancement, avec le code de configuration | Migrer de Docker vers l'app installée (et inversement) sans créer un compte jetable. |

## Jeux de données (ticket 22)

| Choix | Raison |
|---|---|
| Jeu de données lié à un Profil de référence, dont l'arbre donne les colonnes et la Stratégie l'Action attendue | Les étiquettes sont des identifiants de Catégories : il faut un arbre de référence. L'Action reste comparable entre Profils (ticket 23). |
| Email stocké en entier dans le Jeu de données | Les Comparaisons doivent pouvoir être rejouées sans dépendre du serveur IMAP ni de l'emplacement actuel de l'email. |
| `null` (pas étiqueté) distinct de `[]` (aucune Catégorie ne convient) | « Rester en place » est une réponse attendue légitime, à ne pas confondre avec un oubli. |
| Action attendue calculée par le serveur à chaque coche | Une seule implémentation de la Stratégie (`core`), sans embarquer tldts et zod dans le navigateur. |
| Suggestions de pré-étiquetage stockées à part, validées une par une (Entrée) | Un pré-étiquetage faux ne doit pas biaiser l'évaluation (exigence du PRD). |
| Exemple épinglé copié dans une nouvelle Version du Profil | Les Versions sont immuables et autonomes. Une Comparaison sait exactement quels exemples ont été montrés au modèle. |
| UID de retour enregistré à l'Annulation | L'email annulé peut être relu et ajouté au Banc d'essai avec la bonne réponse : c'est la boucle d'amélioration. |

## Comparaison de Profils (ticket 23)

| Choix | Raison |
|---|---|
| Statistiques maison dans `core` (Wilson, McNemar mid-p, Holm, bootstrap à graine fixe), testées sur les tables de la note de recherche | Quelques dizaines de lignes, sans dépendance. Les résultats sont reproductibles d'un affichage à l'autre. |
| Verdict « gagnant » seulement si tous les écarts au meilleur sont démontrés (Holm + intervalle de bootstrap) | Ne jamais annoncer un vainqueur que les données ne soutiennent pas. |
| Exemples épinglés exclus pour tous les Profils comparés | McNemar exige des paires sur les mêmes emails. Exclure un email pour un seul Profil casserait l'appariement. |
| Cache des réponses par (Version, email, passe), métriques recalculées à la lecture | Relancer ou corriger une étiquette ne coûte aucun appel. Les Versions immuables garantissent la validité du cache. |
| Une décision en échec compte comme « reste en place » | C'est ce qui se passe réellement en production. |
| Carte de chaleur à une seule teinte | Lisible par les daltoniens, contrairement à une échelle rouge-vert. |

## Seuils calibrés et passes (ticket 24)

| Choix | Raison |
|---|---|
| Calibration sur les scores déjà en cache, grille de 0,05 en 0,05 | Aucun coût supplémentaire. La grille reste lisible dans un tableau. |
| Seuil proposé = plus petit seuil à précision ≥ 90 %, avec au moins un email retenu | Le meilleur rappel sans sacrifier la précision, sans proposer un seuil fondé sur zéro exemple. |
| Seuils appliqués sur la Version courante (nouvelle Version) | Les Versions sont immuables. On ne réécrit pas l'historique, et on ne perd pas les changements faits depuis la Comparaison. |
| K passes : moyenne par email pour le score, vote majoritaire (égalité = faux) pour McNemar | McNemar exige du 0/1. Le vote majoritaire est l'option retenue par la note de recherche, et l'égalité défavorable évite de surestimer un Profil instable. |

## App installée (ticket 25)

| Choix | Raison |
|---|---|
| Jeton transmis par l'entrée standard (`--session-token-stdin`) | Un argument de ligne de commande est lisible par tout utilisateur local (`ps`). |
| Jeton à usage unique échangé contre un cookie `HttpOnly` `SameSite=Strict`, contrôle de l'hôte | Le jeton ne sert qu'une fois (historique, journaux). Le cookie n'est pas lisible par du JavaScript. Le contrôle de l'hôte bloque le DNS rebinding. |
| Interface statique servie sans jeton, API toutes protégées | Le bundle HTML de Bun est servi avant Hono. La page ne contient aucune donnée, et toute action passe par l'API protégée. |
| Pas de compte admin ni de ré-authentification dans l'app installée | Une seule personne, sur sa propre session. Un mot de passe de plus n'ajouterait rien face à quelqu'un qui contrôle déjà la session. |
| Clé dans le trousseau via `Bun.secrets`, fichier « en attente » transitoire, repli sur fichier | Respecte le PRD sans rendre tout le coffre asynchrone. Aucune clé n'est perdue, même en cas d'arrêt brutal pendant l'écriture. |
| Arrêt par une route protégée plutôt qu'un signal | SIGTERM n'existe pas sous Windows, et Tauri tue le sidecar en SIGKILL par défaut. |
| Test du binaire en mode app installée sous Linux seulement | Ne pas écrire dans le trousseau réel du développeur. La logique du trousseau est testée avec un faux, et le parcours réel est vérifié à la main (procédure documentée). |

## Vie en arrière-plan (ticket 26)

| Choix | Raison |
|---|---|
| Logique de la barre de menus dans le serveur, coquille réduite à interroger et afficher | Testable par `bun test`. Le Rust reste petit, sans logique métier en double. |
| Interrogation toutes les 15 s plutôt qu'un canal poussé | Simple et robuste à la veille : rien à reconnecter. Le coût est négligeable en local. |
| Notifications et webhook alimentés par la même règle (une par heure et par problème) | Un seul comportement à expliquer et à tester. |
| « Trier maintenant » par la file du planificateur | Respecte la limite de Boîtes en parallèle et la file unique par Boîte. |
| Démarrage refusé si la clé est dans un trousseau devenu inaccessible | Ne jamais créer silencieusement une nouvelle clé : ce serait perdre tous les secrets. |

## Releases et image (ticket 27)

| Choix | Raison |
|---|---|
| Release en brouillon, publiée seulement quand tous les livrables sont construits | Une Release à moitié remplie n'est jamais visible ni téléchargeable. |
| Sommes SHA-256 et attestations de provenance pour chaque livrable | L'utilisateur peut vérifier l'intégrité et l'origine, même sans signature d'éditeur. |
| Conteneur non root (UID 10001), sonde de santé intégrée au binaire | Moindre privilège. Pas d'outil en plus dans l'image (`curl`). |
| Port publié sur 127.0.0.1 par défaut ; accès distant seulement via un reverse proxy HTTPS | Jamais d'interface d'administration exposée en clair sur le réseau par erreur. |
| Windows arm64 expérimental | Ne pas bloquer une Release sur la plateforme la moins mûre de la chaîne. |
| Signature macOS prête mais désactivée | Elle dépend d'un compte Apple payant. L'activer ne demande qu'une variable et des secrets. |

## Mises à jour (ticket 28)

| Choix | Raison |
|---|---|
| Vérification quotidienne auprès de l'API GitHub, sans donnée envoyée, désactivable | Informer sans pister. Une requête par jour, sans identifiant d'installation. |
| Dépôt d'origine inscrit à la Release (constante de build) | Le binaire sait d'où il vient sans réglage. Une version de développement ne fait aucune requête. |
| Paquets de mise à jour signés par une clé dédiée, générée hors du dépôt ; manifeste limité aux paquets signés | Une mise à jour ne peut venir que du projet. Un paquet non signé n'est jamais proposé. |
| Arrêt propre du serveur avant l'installation, migration au redémarrage | Pas de Passage interrompu ni de base ouverte pendant le remplacement de l'app. Copie de sécurité avant migration. |
| Compilations depuis un dossier temporaire | Contourne un fichier temporaire que Bun 1.4.5 laisse à chaque `--compile` (23 Go accumulés). |

## Première Release (v0.1.3)

| Choix | Raison |
|---|---|
| Dépôt GitHub public | Les mises à jour de l'app et l'image GHCR doivent se télécharger sans compte. Aucun secret dans l'historique (vérifié avant le push). |
| `set-version` exige que le champ existe, pas qu'il change | Le tag peut égaler la version déjà inscrite (0.1.0) ; seul un champ absent signale une erreur. |
| Le test de Planification réessaie quand la base est verrouillée | Au démarrage, le serveur verrouille la base pour sa copie et ses migrations : en CI, la lecture concurrente échouait. |
| Première Release publiée en v0.1.1 ; brouillon et tag v0.1.0 supprimés | La v0.1.0 avait échoué avant toute publication. Un nouveau tag évite de réécrire un tag déjà poussé. |
| Runner macOS arm64 : `macos-15` | GitHub ne fournit plus `macos-14`. |
| Signature macOS « ad hoc » (`-`) tant que la signature Apple est désactivée | Une identité vide faisait échouer codesign. La signature ad hoc ne demande aucun certificat et suffit pour lancer l'app sur Apple Silicon. |
| AppImage : `libfuse2` + `APPIMAGE_EXTRACT_AND_RUN=1`, build Tauri en `--verbose` | linuxdeploy, lui-même distribué en AppImage, échouait sans FUSE sur le runner arm64. Le mode verbeux rend la cause lisible si l'empaquetage échoue encore. |
| v0.1.1 abandonnée (brouillon et tag supprimés), Release en v0.1.2 | Trois builds de l'app avaient échoué ; rien n'avait été publié. |
| Linux arm64 : `.deb` seul, sans AppImage ni mise à jour automatique | linuxdeploy plante en analysant le binaire serveur Bun sur arm64 (`ldd` échoue). Mieux vaut un paquet fiable qu'une Release bloquée. |
| Envoi des fichiers vers la Release sans `xargs -d` | `xargs -d` n'existe pas sous macOS, ce qui faisait échouer l'envoi des apps macOS pourtant construites. |
| v0.1.2 abandonnée (brouillon et tag supprimés), Release en v0.1.3 | Échec avant publication, rien n'a été distribué. |

## Refonte UX « Console »

| Choix | Raison |
|---|---|
| Direction B « Console » parmi trois prototypes (Épuré, Console, Récit) | Choix de l'utilisateur après essai des trois variantes (branche `prototype/ux-accueil`). |
| Thème sombre et thème clair de même structure, selon la préférence du système | Cible grand public : le sombre seul ne convient pas à tous ; la structure Console reste la même. |
| Accueil = Activité (emails triés), qui remplace Tableau de bord et Journal | La valeur du produit, ce qui a été rangé et pourquoi, passe au premier plan. |
| Navigation en 4 entrées : Activité, Règles de tri, Boîtes, Réglages | Les tâches de l'utilisateur, et non les tables de la base. |
| Compteurs de la barre latérale par Catégorie retenue, pas par dossier IMAP | Le dossier contient le domaine (« Pro/Factures/edf.fr ») : trop fin pour une vue d'ensemble. |
| Palette ⌘K (motif ARIA combobox) pour la navigation et les actions | Tout est faisable au clavier, comme promis par la direction Console, sans surcharger les écrans. |
| « À vérifier » = laissé en place faute de certitude (score sous le seuil) | C'est exactement l'email sur lequel l'avis de l'utilisateur améliore le tri. |
| Détail des coûts déplacé dans Fournisseurs, résumé du mois dans l'Activité | Les coûts se lisent à côté des prix et budgets qui les expliquent ; l'accueil garde l'essentiel. |
| Filtres avancés du Journal retirés de l'interface (gardés dans l'API) | Les vues et la recherche couvrent l'usage courant d'un public non technique. |
| Correction : dossier calculé par la Stratégie de la Version courante, email relu avant tout déplacement | Corriger = « ce que le tri aurait dû faire » ; jamais de déplacement à l'aveugle d'un email déplacé entre-temps. |
| Une correction devient un Exemple épinglé (au plus 20 par Profil) et crée une Version | Le tri apprend des corrections sans prompt illimité ; l'historique des Versions reste exact. |
| L'Annulation d'une correction rétablit l'état d'avant la première correction | Un seul geste pour revenir au point de départ, même après plusieurs corrections. |
| Jeu de données en onglets (Étiquetage par défaut, Ajouter des emails, Comparer) | Le tableau d'étiquetage, où l'on passe le plus de temps, n'est plus enterré sous quatre formulaires. |
| Vocabulaire statistique conservé dans la Comparaison | C'est l'outil de mesure pour qui veut comparer finement ; le verdict en clair, mis en évidence, suffit aux autres. |
| Serveur IMAP déduit de l'adresse pour les fournisseurs courants (liste fixe dans l'interface) | L'utilisateur saisit adresse et mot de passe ; une liste locale n'envoie l'adresse nulle part (pas d'autoconfiguration réseau). |
| Enregistrer une Boîte exige un test de connexion réussi dans l'interface | Une Boîte enregistrée fonctionne ; le certificat est épinglé au passage. |
| Réglages en sections à adresse propre, un bouton Enregistrer par section (pas d'enregistrement automatique) | Liens partageables et retour arrière ; un réglage aux effets réels (fuseau, rétention) se valide explicitement. |
| Premier lancement dans l'ordre Boîte → modèle de langage → règles → aperçu → activation | On part de ce que l'utilisateur connaît (son adresse email) ; l'aperçu sur ses vrais emails précède toute activation. |
| Aperçu sans aucune écriture (ni déplacement, ni décision), au plus 20 emails | Juger le tri avant d'activer, sans polluer l'Activité ; le coût des appels reste borné et annoncé. |

## Modèles de décision OpenRouter (ticket UX 09)

| Choix | Raison |
|---|---|
| Fournisseur par défaut : modèles de décision OpenRouter (API Decisions), autres Fournisseurs en option avancée | Demande de l'utilisateur ; modèles spécialisés pour classer, très peu chers. Les Profils existants continuent de fonctionner. |
| Une question oui/non par Catégorie, probabilité de « oui » = score | Garde plusieurs Catégories par email, les seuils, la calibration, le Banc d'essai et « À vérifier » sans changement. |
| « Pourquoi » rédigé par l'application à partir des probabilités | Ces modèles n'écrivent pas d'explication ; pas de second modèle ni de coût en plus. |
| Liste triée par indice de qualité `decision_index` (benchmarks), pas par le classement d'usage | Le classement d'usage mesure la popularité, pas la justesse ; il n'a pas d'API. |
| Clés de question courtes (`c1`, `c2`…) | L'API limite les clés à 64 caractères ; les identifiants de Catégorie s'allongent avec la profondeur de l'arbre. |
| Question refusée par le modèle = score 0 (« pas répondu »), jamais « non » | Recommandation de la documentation OpenRouter. |
| Tests de bout en bout : un binaire compilé par worker Playwright | Deux workers compilaient au même chemin ; l'un lançait le fichier pendant que l'autre l'écrivait (ETXTBSY en CI). |
| Script de dev `scripts/seed-test-mailbox.ts` : 46 emails fictifs (domaines `.example`) déposés par APPEND dans une Boîte de test | Essayer le tri en conditions réelles sans exposer de vrais emails. Les identifiants viennent d'un fichier `*.local.json` ignoré par git, et le mot de passe n'est jamais affiché. |
| Le client d'API ne lève jamais d'exception (statut 0 hors ligne, `data.error` lisible) | Une exception non rattrapée laissait un bouton « en cours » bloqué ou effaçait l'écran. Un seul point de gestion pour toute l'interface. |
| Filet d'erreur par écran + à la racine | Une erreur d'affichage n'efface que l'écran concerné ; la navigation reste disponible pour repartir. |
| Coquille de bureau : relance automatique du serveur (5 fois en 5 min au plus) | Un serveur arrêté rendait la fenêtre blanche jusqu'au redémarrage de l'app. La limite évite une boucle sur un serveur qui ne démarre plus. |
| Identité « Premium sombre » : signe « rabat + lignes rangées », accent champagne, sombre par défaut | Choix de l'utilisateur (ambiance premium sombre). Le champagne se distingue des accents violets ou bleus habituels et reste lisible en clair (version assombrie). |
| Polices du système, aucune police embarquée ni téléchargée | L'app doit fonctionner hors ligne et rester légère. Le logo ne dépend d'aucune police. |
| Thème mémorisé sur l'appareil (stockage local), pas dans les Réglages du serveur | C'est une préférence d'affichage propre à chaque écran ; un serveur Docker peut être ouvert depuis plusieurs appareils. |
| Loader = le signe de la marque qui se dessine (SVG + CSS, sans bibliothèque) | Attente reconnaissable et légère. Une seule géométrie pour le logo et le loader. Arrêt automatique si « réduire les animations ». |
| Traitements longs lancés depuis l'interface = tâches de fond en mémoire (202 + suivi + arrêt) | La requête ne bloque plus l'interface ni le serveur. En mémoire suffit : le travail est enregistré au fil de l'eau, seul le suivi est perdu en cas de redémarrage. La Planification et le Rattrapage gardent leur file persistante. |
| Arrêt d'un tri = arrêt avant l'email suivant, jamais au milieu d'un email | Pas d'état incohérent : un email est soit traité et enregistré, soit laissé pour le prochain Passage. |
| Mode de tri en colonne `mode` (simulation/review/auto), colonne `simulation` gardée en miroir | Une base restaurée vers une version antérieure ne déplace rien sans accord (review est vu comme une simulation). Migration : réel donne Automatique. |
| Fréquence en langage clair (7 choix), cron en option « Personnalisée » | Grand public : pas d'expression cron à écrire ; les utilisateurs avancés gardent toute la souplesse. |
| Simulation conseillée par défaut à l'activation, mais les trois modes sont proposés | L'utilisateur voit d'abord le tri sur ses vrais emails ; le choix lui reste ouvert dès le départ. |
| Avec validation : seuls les déplacements sont des Propositions | « Laisser en place » ne change rien dans la Boîte : le faire valider ajouterait du travail sans protéger de rien. |
| Refuser une Proposition = Correction « laisser dans la boîte » | Le refus améliore les tris suivants, comme toute correction ; un seul mécanisme d'apprentissage. |
| Accepter rejoue l'Action enregistrée, après vérification de l'email par sa clé | Même garantie que la sortie de simulation : jamais de déplacement à l'aveugle d'un email que l'utilisateur a déjà rangé. |
| Serveur MCP intégré (HTTP streamable, JSON), désactivé par défaut, un jeton par assistant | Choix de l'utilisateur : laisser Claude concevoir les Profils. Désactivé par défaut et jetons révocables : rien n'est exposé sans décision explicite. |
| Outils MCP limités à la conception des Profils (lecture, création, nouvelle Version, Aperçu) | Un assistant peut proposer et essayer, mais activer un Profil, changer le mode de tri ou supprimer reste un geste de l'utilisateur. |
| Implémentation MCP sans SDK | Le sous-ensemble utile (4 méthodes) est petit et testé ; une dépendance de plus n'apportait rien. |
| Passerelle stdio `mail-sorter mcp` pour l'app installée | Son port change à chaque lancement alors que Claude Desktop lance une commande fixe. La passerelle lit le port dans `server.json`. |
| Rubrique « Amélioration » (Pistes, Banc d'essai, Connexions IA), affichée par défaut, masquable dans Réglages > Général | Demande de l'utilisateur : regrouper ce qui sert à affiner les Profils, sans l'imposer. Affichée par défaut pour ne rien retirer à qui utilisait déjà le Banc d'essai ; masquée, le Banc d'essai revient sous les Règles de tri. |
| Réglage d'affichage de la rubrique enregistré côté serveur (`ui.showImprovement`) | Contrairement au thème, c'est un choix d'organisation de l'app, le même sur tous les appareils. |
| Pistes calculées à la demande depuis le journal des décisions, sur 30 jours, sans table en plus | Toujours à jour, rien à migrer ni à purger ; 30 jours suit les changements récents de Profil sans perdre le volume nécessaire. |
| Taux d'erreur = (Corrections + Annulations) / emails décidés ; pannes exclues, « À vérifier » compté à part | Une panne n'est pas une erreur de tri ; un email laissé « À vérifier » est une hésitation, pas une erreur, et appelle un autre conseil (seuil, descriptions). |
| Outil MCP `get_improvement` (lecture seule) | Claude peut partir des vraies erreurs du Profil pour proposer une nouvelle Version, que l'utilisateur active lui-même. |
| Nouveau nom visible : **Krino** (grec *krinō*, « trier, discerner ») ; identifiants techniques inchangés (`mail-sorter`) | Choix de l'utilisateur. Garder les identifiants évite toute migration : dossier de données, clé du trousseau, mises à jour et image Docker continuent de fonctionner. |
| Identité « bleu IA » à la place du champagne : fond nuit mat, accent bleu, bouton principal bleu à léger halo, boutons secondaires en verre | Demande de l'utilisateur (« classe mais pas bling-bling », « boutons verre ou bleu avec un léger halo », « on est dans l'IA »). Un seul accent et un halo réservé au bouton principal gardent l'ensemble sobre. Remplace la ligne « Premium sombre » ci-dessus. |
| Logo : même signe (rabat et lignes rangées) + un éclat à quatre branches au bout de la dernière ligne | Garde la reconnaissance du signe existant et ajoute la touche IA demandée sans pictogramme convenu (cerveau, robot). |
| Plus de scintillements dans les illustrations ; l'éclat y reste immobile | Le mouvement permanent faisait « bling » ; l'animation est réservée aux attentes (loader, ouverture). |
| L'icône d'alerte de la barre de menus est en bleu (pas en noir « modèle ») | Une image en couleur n'est pas adaptée par macOS : un signe noir disparaîtrait sur une barre sombre. |
| Mouvement commun : jetons `--ease` (ressort `cubic-bezier(0.32, 0.72, 0, 1)`), `--dur-fast/--dur/--dur-slow` ; entrée des blocs d'un écran échelonnée (glissement, fondu, mise au point) ; appui des boutons en ressort | Demande « de l'animation à l'Apple ». Des jetons partagés gardent tous les mouvements cohérents ; les durées restent courtes pour ne jamais ralentir l'usage. |
| Animations d'entrée en `backwards`, jamais `both` | Une animation de transformation maintenue après la fin crée un nouveau repère pour les éléments en position fixe (panneaux, feuilles) et les décalerait. |
| Écran d'ouverture : liseré de lumière conique qui tourne autour de la tuile + halo bleu qui la suit (bureau et web) ; loader d'écran = signe qui se dessine, éclat qui s'allume, halo en orbite | Demande « un loader à l'ouverture avec un halo qui se déplace ». En CSS pur (`@property` pour l'angle), sans bibliothèque ni image animée. |
| « Réduire les animations » : tout mouvement s'arrête, le loader garde un simple battement | Accessibilité ; l'attente reste visible sans mouvement. |
| Nom du paquet d'installation = Krino (`Krino.app`, `Krino_<version>_….dmg`), identifiant `app.mail-sorter.desktop` et binaire serveur `mail-sorter` inchangés | Le nom visible change partout, y compris dans le Finder ; l'identifiant garde le même dossier de données et la même clé du trousseau. Une app déjà installée et mise à jour par l'updater garde son chemin `mail-sorter.app` mais affiche Krino. |
| Serveur MCP présenté sous le nom `krino` (configurations proposées, `serverInfo`) ; variable `MAIL_SORTER_MCP_TOKEN` et commande `mail-sorter mcp` inchangées | Ce que l'utilisateur lit dans Claude suit le nouveau nom ; les jetons et configurations déjà en place continuent de fonctionner. |
| Charge utile des webhooks : `app.name` reste `mail-sorter`, les textes disent Krino | `app.name` est un identifiant que des automatisations peuvent filtrer ; le texte est ce que lit l'utilisateur. |
| Système de contrôles : 36 px pour champs, listes et boutons, 28 px en compact, retrait 12 px, rayon 8 px (jetons `--control-*`) | Les hauteurs variaient de 27 à 37 px sur une même ligne (listes natives, boutons « small », contrôle segmenté). Une hauteur fixe par jeton garde tout aligné, quel que soit le navigateur. |
| Liste déroulante, cases à cocher et radios dessinées dans la charte | Les contrôles natifs n'ont ni la même hauteur ni le même rendu selon le système ; dessinés, ils suivent les thèmes clair et sombre. |
| États et bannières : surface neutre + pastille de couleur | Les fonds jaunes et rouges empilés criaient ; la couleur ne porte plus que le sens. |
| Secret à ressaisir : réponse 409 avec un message clair, gestionnaire d'erreurs global | Une clé maîtresse perdue est un état connu, pas une panne : l'utilisateur doit savoir quoi ressaisir. Les autres erreurs inattendues répondent en JSON. |
| Confiance dans la liste de l'Activité en pourcentage, en orange sous le seuil | Une barre presque pleine partout ne distinguait rien ; un chiffre se compare d'un coup d'œil, la couleur ne marque que l'hésitation. |
| Détail d'un email : l'annulation sous la destination, 4 scores puis le reste replié, fondu de défilement | L'action suit l'information qu'elle corrige ; la liste complète des scores repoussait tout le reste hors de vue. |
