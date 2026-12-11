# mail-sorter : spécification v1

Statut : prête à découper en tickets d'implémentation (`/to-tickets`), le 2026-12-11.
Sources : la carte [`.scratch/mail-sorter-spec/map.md`](../../.scratch/mail-sorter-spec/map.md). Chaque section renvoie au ticket qui porte la décision et son détail. En cas de doute, c'est le ticket qui fait foi.
Vocabulaire : [`CONTEXT.md`](../../CONTEXT.md). Les termes en gras (Boîte, Profil de décision, Passage…) y sont définis.
Architecture : [ADR 0001 : un seul binaire Bun, servi par Docker ou embarqué dans Tauri](../adr/0001-stack-bun-tauri.md).

## 1. Le produit

mail-sorter surveille une ou plusieurs **Boîtes** IMAP et range leurs emails dans des dossiers, selon les décisions d'un modèle de langage. Le comportement de chaque Boîte est réglé par un **Profil de décision** interchangeable : Fournisseur et modèle, consignes, arbre de **Catégories**, **Stratégie de rangement**. Un **Banc d'essai** permet d'étiqueter des emails à la main et de comparer plusieurs Profils pour trouver celui qui range le mieux.

Il est destiné à **un seul administrateur**. Le logiciel est open source (dépôt GitHub public, AGPL-3.0) et se distribue sous deux formes issues du même code :
- une **image Docker** (serveur ou machine locale) ;
- une **application installable** : `.dmg` sur macOS, `.exe` sur Windows, AppImage et `.deb` sur Linux.

### Règles transverses

- **Tout se paramètre dans l'application.** Rien au build, aucune variable d'environnement métier. Au lancement, le binaire ne reçoit que `--data-dir`, `--host`, `--port` et, pour l'app installée, le jeton de session.
- **IMAP standard uniquement.** Identifiant et mot de passe sur TLS, extensions détectées via `CAPABILITY`. Ni OAuth2, ni code propre à un fournisseur de messagerie. Capacités utilisées : lire, créer des dossiers, déplacer. L'Annulation est un déplacement inverse.
- **Aucune dépendance Vercel.** Pas de SMTP.

## 2. Architecture

Décisions : [Choix de la stack et de l'architecture](../../.scratch/mail-sorter-spec/issues/07-choix-de-la-stack.md), [Valider Bun](../../.scratch/mail-sorter-spec/issues/14-prototype-validation-bun.md).

- **TypeScript sur Bun**, compilé en **un seul binaire** (`bun build --compile`). Il sert d'`ENTRYPOINT` Docker et de sidecar à une coquille **Tauri v2**. La compatibilité a été validée par prototype : IMAP réel, SQLite, Docker et sidecar.
- **Hono** pour l'API, **React** pour l'UI, bundlée par le **bundler HTML de Bun** et embarquée dans le binaire. Vite n'est pas utilisé, choix fait au ticket « UI de base et accès Docker ».
- **SQLite** (un fichier dans le répertoire de données), accédé avec **Drizzle ORM**.
- **Un seul processus** : **croner** pour la Planification, plus une table de tâches SQLite (reprise après redémarrage, file par Boîte).
- **imapflow** pour IMAP. Ne pas compter sur `SEARCH HEADER Message-ID`, qui n'est pas fiable : repérer les emails par UID et lire l'enveloppe par FETCH.
- **LLM** : SDK officiels `openai` (URL configurable : OpenAI, OpenRouter, Ollama, LM Studio) et `@anthropic-ai/sdk`, derrière une couche maison qui valide les réponses avec zod. Détail : [Abstraction multi-fournisseurs LLM](../../.scratch/mail-sorter-spec/issues/02-abstraction-fournisseurs-llm.md).
- **Monorepo Bun workspaces** :
  - `packages/core` : le domaine, sans dépendance HTTP ;
  - `apps/server` : API et binaire ;
  - `apps/web` : UI ;
  - `apps/desktop` : coquille Tauri.
- **Tests** : `bun test` (domaine et API, serveur IMAP de test en conteneur, ex. GreenMail) et Playwright pour l'UI.

## 3. Fonctionnalités

### 3.1 Boîtes et Cycle de traitement

Décisions : [Cycle de traitement d'une Boîte](../../.scratch/mail-sorter-spec/issues/06-cycle-de-traitement-boite.md), [Limites de débit IMAP et gros Rattrapages](../../.scratch/mail-sorter-spec/issues/20-limites-de-debit-imap.md), [Stockage des secrets](../../.scratch/mail-sorter-spec/issues/08-secrets-et-identifiants.md).

- **Réglages d'une Boîte** :
  - connexion : hôte, port, TLS obligatoire, identifiant, mot de passe (en écriture seule), certificat auto-signé épinglé sur demande ;
  - **Dossiers surveillés** (INBOX par défaut) et **Dossier racine** optionnel ;
  - **Planification** (expression cron) ;
  - plafond par Passage (50 par défaut) ;
  - **Profil de décision** actif ;
  - **Mode simulation** ;
  - test de connexion.
- **Passage** :
  - il traite les emails arrivés depuis le Passage précédent, lus ou non, dans la limite du plafond ;
  - un registre local (Message-ID, empreinte, UID/UIDVALIDITY) évite tout retraitement ;
  - un email déplacé à la main entre-temps n'est plus touché.
- **Activation** : elle fixe un point de départ. L'historique ne se traite que par un **Rattrapage** manuel : choix d'une période, estimation du coût, lots de 50, pause de 30 s, reprise après interruption, possibilité de mettre en pause ou d'annuler.
- **Passage de reprise** : un seul Passage au démarrage ou au réveil si des créneaux ont été manqués, dans les deux formes de distribution.
- **Erreurs** :
  - échec LLM : 3 essais sur les Passages suivants, puis abandon signalé ;
  - identifiants refusés : la Boîte se met en pause ;
  - surcharge : attente exponentielle jusqu'à 15 min, puis pause et alerte après 5 échecs.
- **Concurrence** :
  - une connexion IMAP et une file par Boîte ;
  - 3 Boîtes en parallèle en Docker, 2 dans l'app installée ;
  - jamais deux Passages simultanés sur une même Boîte ;
  - **Pause globale** possible.
- **Mode simulation** : les décisions sont journalisées sans Action. En quittant ce mode, on peut appliquer les décisions simulées encore valables.
- **Changement de Profil ou de Version** : il ne s'applique qu'aux nouveaux emails.

### 3.2 Profils de décision

Décisions : [Contenu d'un Profil de décision](../../.scratch/mail-sorter-spec/issues/05-contenu-profil-de-decision.md), [Modèle de la Stratégie de rangement](../../.scratch/mail-sorter-spec/issues/04-strategie-de-rangement.md), [Format d'export des Profils](../../.scratch/mail-sorter-spec/issues/16-format-export-profils.md).

- **Modèle** : Fournisseur, modèle, modèle de repli, température.
- **Entrée envoyée au modèle**, réglable par cases à cocher :
  - activés par défaut : expéditeur, sujet, date, destinataires, corps nettoyé et tronqué à 2 000 caractères ;
  - activables : noms des pièces jointes, en-têtes de liste.
- **Prompt** : construit par l'app, enrichi de consignes libres, consultable en entier.
- **Exemples épinglés** : tirés d'un Jeu de données, exclus de l'évaluation du Profil qui les utilise.
- **Sortie du modèle** : un score 0–1 par Catégorie et une justification d'une phrase. Le schéma JSON est aplati : une propriété requise par Catégorie, identifiant stable.
- **Seuils** : un seuil global, surchargeable par Catégorie. Le Banc d'essai propose des seuils calibrés.
- **Masquage des données sensibles** : optionnel.
- **Versions immuables** : toute modification crée une nouvelle **Version de Profil**.
- **Catégories hiérarchiques** :
  - le modèle vise une feuille, et n'attribue un parent qu'en repli ;
  - si un parent et une de ses enfants sont attribués, l'enfant prime.
- **Stratégie de rangement** :
  - **Gabarit de chemin** par Catégorie, hérité du parent, surchargeable ; variables `{categorie}`, `{domaine}` (domaine enregistré selon la Public Suffix List, avec alias), `{expediteur}`, `{annee}`, `{mois}` ;
  - priorité donnée par l'ordre de l'arbre ;
  - cible « rester en place » possible ;
  - si la décision est incertaine, l'email reste en place (dossier de repli optionnel) ;
  - dossiers créés à la demande.
- **Export et import** :
  - YAML avec JSON Schema versionné, une Version par fichier, jamais de secret ;
  - exemples exclus par défaut ;
  - à l'import, association à un Fournisseur local ; en cas de conflit, nouvelle Version ou copie ;
  - `formatVersion` et migrations ; identifiants de Catégories conservés.
- **Modèles fournis** : Personnel, Professionnel, Indépendant / mixte, Vide.

### 3.3 Fournisseurs

- Deux types : OpenAI-compatible (URL de base configurable) et Anthropic natif.
- Clé chiffrée, en écriture seule.
- Découverte des modèles disponibles, **filtrée sur les seuls modèles de décision** : texte vers texte, avec sortie structurée ou appel d'outils. Les modèles d'embedding, d'image, d'audio, de modération et de rerank sont exclus. Un modèle aux capacités inconnues n'est accepté qu'après un test de sortie structurée réussi.
- Limites de débit réglables : 60 requêtes/min et 4 appels simultanés par défaut, 1 simultané pour un modèle local.
- Table de prix modifiable.
- Budget mensuel optionnel : alerte à 80 %, suspension des Passages à 100 %.

### 3.4 Banc d'essai

Décisions : [UX du Banc d'essai](../../.scratch/mail-sorter-spec/issues/09-ux-banc-d-essai.md) (prototype retenu : variante C), [Métriques d'une Comparaison](../../.scratch/mail-sorter-spec/issues/03-metriques-multi-etiquettes.md).

- **Jeu de données** :
  - import depuis une Boîte (par dossier et période, avec un plafond par expéditeur), depuis une recherche, depuis le journal des décisions, ou depuis des fichiers `.eml` / `.mbox` ;
  - **Pré-étiquetage** optionnel par un Profil.
- **Étiquetage en tableur** :
  - une ligne par email ;
  - les colonnes suivent l'arbre de Catégories ;
  - une colonne « Action attendue » se met à jour en direct.
- **Comparaison** :
  - **métrique principale : exactitude de l'Action** ;
  - affichés en complément : exact match des Catégories, micro et macro-F1, score hiérarchique (½ point si seul le parent est correct) ;
  - verdict par McNemar mid-p avec correction de Holm et bootstrap apparié ;
  - aucun verdict sous 50 emails ;
  - résultats en cartes de chaleur (F1 par Catégorie × Profil) et matrice Action attendue × Action obtenue ;
  - K = 1 passe par défaut, K = 3 proposé si les Profils ne se départagent pas ;
  - réponses en cache ;
  - si les arbres de Catégories diffèrent, la comparaison se fait sur l'Action et un avertissement est affiché.
- **Seuils calibrés** : tableau précision / rappel par seuil. « Appliquer » crée une nouvelle Version du Profil.

### 3.5 Suivi de l'activité

Décisions : [Suivi de l'activité](../../.scratch/mail-sorter-spec/issues/19-suivi-de-l-activite.md).

- **Tableau de bord** : une carte par Boîte, compteurs du jour, coût du mois, dernières décisions.
- **Journal des décisions** :
  - filtres, recherche et détail de chaque décision ;
  - ajout à un Jeu de données ;
  - **Annulation** : l'email revient dans son dossier d'origine, n'est plus jamais retraité, et l'UI propose une correction dans le Banc d'essai.
  - Conservation 90 jours.
- **Écrans dédiés** : emails en échec, Boîtes en pause.
- **Alertes** : dans l'UI, plus un **webhook** optionnel (JSON générique) dans les deux formes. Résumé quotidien à 18 h, envoyé seulement s'il y a eu de l'activité.
- **Logs** : texte, ou JSON avec `--log-format json`. Jamais de secret ni de contenu d'email.

### 3.6 Premier lancement, accès, sécurité

Décisions : [Premier lancement et accès à l'UI](../../.scratch/mail-sorter-spec/issues/17-premier-lancement-et-acces-ui.md), [Stockage des secrets](../../.scratch/mail-sorter-spec/issues/08-secrets-et-identifiants.md).

- **Assistant de premier lancement** :
  1. compte admin (Docker seulement) ;
  2. Fournisseur, avec un test ;
  3. Boîte, avec un test, en Mode simulation ;
  4. Profil à partir d'un modèle.

  Chaque étape peut être sautée.
- **Docker** :
  - un code de configuration à usage unique apparaît dans les logs au premier démarrage ;
  - mot de passe admin haché en Argon2id ;
  - cookie de session de 30 jours glissants ;
  - limitation des tentatives ;
  - 2FA TOTP optionnelle ;
  - `mail-sorter reset-admin` en cas de mot de passe oublié ;
  - HTTPS assuré par un reverse proxy.
- **App installée** :
  - pas de login ;
  - écoute sur `127.0.0.1`, port libre choisi par Tauri ;
  - jeton de session aléatoire exigé sur chaque requête.
- **Secrets** :
  - chiffrés en AES-256-GCM, avec une clé maîtresse générée au premier lancement (trousseau du système pour l'app installée, fichier dans le volume pour Docker) ;
  - si la clé est perdue, les Boîtes se mettent en pause et les secrets sont à ressaisir ;
  - rotation possible depuis les réglages.
- **Sauvegarde complète** :
  - un seul fichier, chiffré par une phrase de passe ;
  - sert aussi à migrer entre l'app installée et Docker ;
  - une sauvegarde plus ancienne est restaurée puis migrée.

### 3.7 App installée

Décisions : [Comportement de l'app installée en arrière-plan](../../.scratch/mail-sorter-spec/issues/15-app-installee-arriere-plan.md).

- Lancement à l'ouverture de session proposé quand on active la première Boîte.
- Fermer la fenêtre laisse l'app dans la barre de menus. Menu de l'icône : état et dernier Passage, Pause globale, « Trier maintenant », Ouvrir, Quitter.
- Notifications système en cas de problème (au plus une par heure et par problème), plus le résumé quotidien.
- Arrêt du sidecar par SIGTERM, avec un arrêt forcé seulement en dernier recours.

### 3.8 Distribution et mises à jour

Décisions : [Signature et distribution](../../.scratch/mail-sorter-spec/issues/13-signature-et-distribution.md), [Mises à jour, migrations et déploiement](../../.scratch/mail-sorter-spec/issues/18-mises-a-jour-et-deploiement.md), [Packaging](../../.scratch/mail-sorter-spec/issues/10-packaging-applications-installables.md).

- **Publication** : GitHub Releases et GHCR. Builds x64 et arm64 partout. Image Docker multi-arch, avec des tags SemVer et `latest`.
- **CI** : GitHub Actions, avec une matrice macOS / Windows / Linux.
- **Signature** : macOS et Windows ne sont pas signés en v1, et une procédure documentée explique comment ouvrir l'app malgré l'avertissement. L'étape de notarisation est déjà prête, mais désactivée.
- **Mises à jour** :
  - app installée : updater Tauri, avec la clé du projet ;
  - Docker : l'UI signale qu'une nouvelle version existe.
- **Migrations SQLite** : appliquées au démarrage, après une copie de la base (3 copies gardées). Pas de migrations descendantes : `restore-before-upgrade` restaure la copie.
- **Fichiers fournis** : `compose.yml` (minimal) et `compose.caddy.yml` (HTTPS automatique).

## 4. Découpage en lots

**Ordre : le cœur d'abord, l'UI ensuite.** Chaque lot est livrable et testable de bout en bout. **La v1, première Release publique, regroupe les 7 lots.**

| Lot | Contenu | Résultat vérifiable |
|---|---|---|
| **1. Socle** | Monorepo Bun workspaces, binaire unique (`--data-dir`, `--host`, `--port`), SQLite + Drizzle + migrations avec copie préalable, chiffrement des secrets et clé maîtresse, logs, CI de base (lint, tests, compilation des binaires), image Docker de dev | `docker run` démarre et `/api/health` répond ; un secret survit à un redémarrage |
| **2. Décider** | Boîte (connexion, test, Dossiers surveillés), Fournisseurs (OpenAI-compatible, Anthropic, limites de débit, table de prix), Profil de décision (Versions, Catégories hiérarchiques, prompt, sortie validée, seuils, masquage), Stratégie de rangement (Gabarits de chemin, `{domaine}` via la Public Suffix List) | Une commande CLI de dev classe un email réel et affiche l'Action qui serait faite, en Mode simulation |
| **3. Ranger** | Planification croner + table de tâches, file par Boîte, Cycle de traitement (registre, plafond, erreurs, pauses), Passage de reprise, Actions réelles (création de dossier, MOVE), journal des décisions, Annulation, Rattrapage, budgets, webhook | Une Boîte de test (GreenMail en CI, puis une vraie Boîte) est triée automatiquement à chaque créneau |
| **4. UI** | Assistant de premier lancement, login Docker (Argon2id, TOTP, code de configuration, `reset-admin`), écrans Boîtes, Fournisseurs, Profils (éditeur d'arbre par glisser-déposer), journal, tableau de bord, échecs et pauses, réglages, export et import des Profils, Sauvegarde complète | Un nouvel admin installe, configure et suit son tri sans toucher à un fichier |
| **5. Banc d'essai** | Jeux de données (imports, Pré-étiquetage), étiquetage en tableur, Comparaison (métriques, verdict, cartes de chaleur, K passes, cache), seuils calibrés, ajout depuis le journal | Deux Profils comparés sur 100 emails étiquetés donnent un verdict reproductible |
| **6. App installée** | Coquille Tauri v2 : sidecar (port libre, jeton, SIGTERM), icône et menu, lancement à l'ouverture de session, notifications système, dossier de données standard | Le `.dmg` / `.exe` / AppImage trie en arrière-plan, fenêtre fermée |
| **7. Distribution** | Matrice CI multi-OS et multi-arch, GitHub Releases, GHCR multi-arch, updater Tauri, `compose.yml` et `compose.caddy.yml`, documentation (installation, « Ouvrir quand même », SmartScreen, reverse proxy) | Une Release taguée publie tous les livrables et l'app installée se met à jour seule |

## 5. Hors périmètre

- Multi-utilisateurs, SaaS, facturation.
- A/B en production : le Banc d'essai reste hors-ligne.
- Temps réel via IMAP IDLE.
- OAuth2 et code propre à un fournisseur. Microsoft 365 et Outlook.com ne sont donc pas pris en charge ; Gmail fonctionne avec un mot de passe d'application.
- Envoi, réponse ou suppression d'emails, alertes par e-mail, SMTP.
- Signature des applications en v1 (prévue, désactivée).
