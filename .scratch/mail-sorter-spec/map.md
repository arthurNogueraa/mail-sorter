# Carte : mail-sorter, de l'idée à la spec

Label: wayfinder:map

## Destination

**Atteinte le 2026-12-11** : [docs/spec/PRD.md](../../docs/spec/PRD.md). Suite : `/to-tickets`.

Une **spec prête à coder** pour mail-sorter : PRD fonctionnel, glossaire (`CONTEXT.md`), choix de stack et d'architecture, découpage en lots d'implémentation, à passer ensuite à `/to-tickets` ou `/implement`.

## Notes

- Domaine : tri d'emails IMAP piloté par LLM, avec un Banc d'essai. Vocabulaire canonique dans `../../CONTEXT.md` (Boîte, Profil de décision, Catégorie, Stratégie de rangement, Action, Mode simulation, Jeu de données, Comparaison).
- Skills à consulter : `grilling` et `domain-modeling` pour chaque ticket HITL ; `research` pour les tickets AFK.
- Préférence : questions posées en QCM interactif (AskUserQuestion), recommandation en premier.
- Préférence : aucune dépendance Vercel.
- Projet open source : dépôt GitHub public, licence AGPL-3.0.
- Tracker : markdown local (`issues/NN-*.md`). Les recherches sont enregistrées dans `research/` (le projet n'est pas encore un dépôt git, donc pas de branche `research/*`).
- Cadrage acquis à la création de la carte :
  - auto-hébergé, **un seul administrateur**, plusieurs Boîtes ;
  - **deux formes de distribution**, issues du même code : une **image Docker** (serveur ou local) et une **application installable sur sa propre machine** : `.dmg` (macOS), `.exe` (Windows), exécutable Linux (AppImage ou équivalent) ;
  - **UI web** servie par le conteneur, Profils exportables et importables (YAML/JSON) ;
  - Profil de décision indépendant et réutilisable ; une Boîte a exactement un Profil actif ;
  - décision **multi-étiquettes** ; l'utilisateur choisit sa **Stratégie de rangement** (par défaut : Catégorie puis sous-dossier du domaine de l'expéditeur) ;
  - **Mode simulation** par Boîte ; **Planification cron propre à chaque Boîte** ;
  - **Tout le paramétrage se fait dans l'application** : rien à configurer avant le build ni dans des fichiers ou variables d'environnement à éditer. L'image est générique ; Boîtes, Fournisseurs, clés, Profils, Planifications et compte admin se règlent depuis l'UI. Seuls restent au lancement les réglages propres à Docker (port exposé, volume de données) ; l'application installable ne demande rien en dehors d'elle-même.
  - **IMAP standard uniquement** : identifiant et mot de passe sur TLS, extensions détectées via `CAPABILITY`, aucun code ni dépendance propre à un fournisseur (Google, Microsoft…).
  - Banc d'essai **hors-ligne** : Jeu de données importé d'une Boîte ou de fichiers `.eml`/`.mbox`, étiqueté à la main, Comparaison de N Profils.

## Decisions so far

<!-- une ligne par ticket résolu : [titre](issues/NN-slug.md) : résumé -->

- [Bibliothèques IMAP : capacités et limites par écosystème](issues/01-bibliotheques-imap.md) : imapflow (Node) la plus complète, imapclient (Python) avec repli MOVE à écrire, imapengine (PHP) ; mots-clés personnalisés non garantis par tous les serveurs.
- [Abstraction multi-fournisseurs LLM et sortie structurée](issues/02-abstraction-fournisseurs-llm.md) : un adaptateur OpenAI-compatible et un adaptateur Anthropic natif ; schéma JSON portable (une propriété par Catégorie) ; confiance déclarée à calibrer par le Banc d'essai.
- [Packaging en applications installables (.dmg, .exe, Linux)](issues/10-packaging-applications-installables.md) : CI par OS obligatoire ; Tauri v2 en coquille et serveur en sidecar ; écart minimal avec un binaire serveur TypeScript commun à Docker et à l'installable ; signature Apple à 99 $/an.
- [Choix de la stack et de l'architecture](issues/07-choix-de-la-stack.md) : TypeScript sur Bun en binaire unique (Docker et sidecar Tauri v2), Hono, React + Vite, SQLite + Drizzle, un seul processus avec croner, imapflow, SDK officiels OpenAI et Anthropic (sans Vercel), monorepo Bun ; Bun conditionnel à un prototype, repli Node SEA.
- [Modèle de la Stratégie de rangement](issues/04-strategie-de-rangement.md) : Stratégie dans le Profil ; Catégories hiérarchiques (feuille visée, parent en repli) ; gabarit de chemin hérité et surchargeable avec {domaine}, {expediteur}, {annee}, {mois} ; priorité = ordre de l'arbre ; rien ne bouge quand c'est incertain ; dossiers créés à la demande.
- [Contenu d'un Profil de décision et entrée du modèle](issues/05-contenu-profil-de-decision.md) : entrée réglable (corps nettoyé, 2 000 caractères), prompt construit par l'app avec consignes libres, exemples épinglés, score par Catégorie et justification, seuils calibrés par le Banc d'essai, masquage optionnel, versions immuables.
- [Cycle de traitement d'une Boîte](issues/06-cycle-de-traitement-boite.md) : nouveaux emails des Dossiers surveillés, 50 par Passage ; historique seulement par Rattrapage manuel ; registre local par Message-ID ; 3 réessais LLM ; pause sur identifiants refusés ; Boîtes en parallèle ; journal 90 jours.
- [UX du Banc d'essai : étiquetage et Comparaison](issues/09-ux-banc-d-essai.md) : variante tableur + cartes de chaleur ; exactitude de l'Action comme métrique principale ; score hiérarchique à part ; seuils calibrés appliqués en nouvelle Version ; import depuis Boîte, recherche, journal ou fichiers.
- [Stockage des secrets et identifiants](issues/08-secrets-et-identifiants.md) : AES-256-GCM, clé maîtresse générée au premier lancement (trousseau système ou fichier du volume) ; secrets en écriture seule ; sauvegarde complète chiffrée par phrase de passe ; jamais de secret dans un export de Profil ; TLS obligatoire.
- [Signature et distribution des applications installables](issues/13-signature-et-distribution.md) : dépôt GitHub public en AGPL-3.0, Releases et GHCR ; x64 et arm64 ; AppImage et .deb ; macOS et Windows non signés en v1 avec procédure documentée ; updater Tauri, Docker mis à jour à la main.
- [Valider Bun : imapflow, bun:sqlite et sidecar Tauri notarisé](issues/14-prototype-validation-bun.md) : Bun validé (binaire 87–106 Mo, Docker, sidecar Tauri, IMAP réel Infomaniak avec MOVE et UIDPLUS) ; ne pas compter sur SEARCH HEADER ; arrêt du sidecar par SIGTERM ; `--host` en argument.
- [Comportement de l'app installée en arrière-plan](issues/15-app-installee-arriere-plan.md) : lancement au démarrage proposé à la première Boîte ; fermer = rester dans la barre de menus ; pause globale et « trier maintenant » ; un Passage de reprise après interruption (aussi en Docker) ; notifications de problèmes et résumé quotidien ; port libre et jeton de session.
- [Format d'export et d'import des Profils de décision](issues/16-format-export-profils.md) : YAML avec JSON Schema versionné ; une Version par fichier ; jamais de secret ; exemples exclus par défaut ; association du Fournisseur à l'import ; nouvelle Version ou copie en cas de conflit ; identifiants de Catégories stables.
- [Premier lancement et accès à l'UI](issues/17-premier-lancement-et-acces-ui.md) : assistant en 4 étapes avec modèles de Profil ; code de configuration dans les logs Docker ; mot de passe Argon2id et 2FA TOTP optionnelle ; `reset-admin` dans le conteneur ; HTTPS par reverse proxy.
- [Mises à jour, migrations et déploiement](issues/18-mises-a-jour-et-deploiement.md) : migrations au démarrage après copie de la base ; pas de migrations descendantes (restauration de la copie) ; sauvegardes anciennes migrées ; valeurs par défaut propres à Docker et à l'app installée ; `compose.yml` et `compose.caddy.yml` ; tags SemVer.
- [Suivi de l'activité : journal, alertes et coûts](issues/19-suivi-de-l-activite.md) : UI et webhook optionnel, sans SMTP ; coûts suivis, budget mensuel par Fournisseur ; tableau de bord par Boîte ; journal filtrable avec annulation d'une Action et ajout à un Jeu de données ; logs texte ou JSON.
- [Limites de débit IMAP et gros Rattrapages](issues/20-limites-de-debit-imap.md) : une connexion et une file par Boîte ; Rattrapage par lots de 50 avec pause et reprise ; attente exponentielle puis pause en cas de surcharge ; débit limité par Fournisseur et partagé.
- [Découpage de la construction en lots et rédaction de la spec](issues/21-decoupage-en-lots.md) : 7 lots, le cœur avant l'UI, tous dans la v1 ; spec livrée dans `docs/spec/PRD.md` ; dépôt git initialisé.
- [Métriques d'une Comparaison multi-étiquettes sur petits Jeux de données](issues/03-metriques-multi-etiquettes.md) : exact match en métrique principale, exactitude de l'Action à côté ; McNemar et bootstrap apparié pour désigner un gagnant ; 100 emails au minimum.

## Not yet specified

<!-- toute la zone floue restante a été transformée en tickets le 2026-12-11 -->

## Out of scope

- Multi-utilisateurs, SaaS, facturation : la v1 vise un seul administrateur.
- A/B **en production** (répartir le flux réel entre deux Profils) : le Banc d'essai reste hors-ligne.
- Temps réel via IMAP IDLE : la Planification cron suffit en v1.
- [Authentification Gmail et Microsoft 365 dans un outil auto-hébergé](issues/11-authentification-gmail-microsoft.md) et [Vérifier MOVE, mots-clés et UIDPLUS sur Gmail et Exchange Online](issues/12-tester-gmail-exchange-online.md) : aucune dépendance aux fournisseurs. IMAP standard, identifiant et mot de passe sur TLS, sans OAuth2 ni code propre à Gmail ou Microsoft. Microsoft 365 et Outlook.com ne sont donc pas pris en charge.
- Envoi, réponse ou suppression d'emails, y compris les alertes par e-mail (pas de SMTP) : les capacités IMAP se limitent à lire, créer des dossiers et déplacer. L'annulation d'une Action n'est qu'un déplacement inverse.
