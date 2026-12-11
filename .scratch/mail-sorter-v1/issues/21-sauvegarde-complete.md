# 21: Sauvegarde complète

**What to build:** Toute l'installation tient dans un seul fichier chiffré, pour restaurer ou migrer entre Docker et l'app installée. Référence : PRD §3.6.

**Blocked by:** 03 « Secrets chiffrés et clé maîtresse », 06 « UI de base et accès Docker »

**Status:** done

- [x] Export d'un fichier unique (base et secrets) chiffré par une phrase de passe choisie
- [x] Restauration avec re-chiffrement des secrets par la clé locale
- [x] Une sauvegarde plus ancienne est restaurée puis migrée ; une plus récente est refusée
- [x] Rotation de la clé maîtresse accessible depuis les réglages
- [x] Test aller-retour sauvegarde → restauration sur une installation vierge

## Comments

- Format `.msbackup` : `MSBACKUP` · longueur de l'en-tête · en-tête JSON en clair · contenu chiffré · étiquette GCM. L'en-tête (format, version de l'app, date, nombre de migrations, paramètres scrypt, IV) est **authentifié** (AAD) : le modifier rend le fichier invalide.
- Chiffrement : clé dérivée de la phrase de passe par **scrypt** (N = 2^17, r = 8, p = 1, sel aléatoire), puis **AES-256-GCM**. La phrase de passe fait au moins 12 caractères. À la lecture, des paramètres scrypt démesurés sont refusés, pour qu'un fichier piégé ne puisse pas épuiser la mémoire.
- Contenu (compressé) : les secrets **en clair, uniquement dans le fichier chiffré**, et une copie `VACUUM INTO` de la base, sans la table des secrets (chiffrés par la clé locale, inutiles ailleurs) ni les sessions.
- Restauration en place, sans redémarrage. La base sauvegardée est d'abord ouverte par le migrateur dans un dossier de travail : une base plus ancienne est migrée, une plus récente est refusée (« mettez l'application à jour »). Ensuite, dans **une seule transaction**, toutes les tables de données sont remplacées (colonnes nommées explicitement), les secrets sont **re-chiffrés par la clé locale** et toutes les sessions sont fermées. Les tables internes (`_migrations`, `_app_meta` : clé locale, version) ne sont pas touchées. Refusée si un Passage tourne.
- Accès : exporter, restaurer sur une installation en service et faire tourner la clé exigent une **ré-authentification** (mot de passe admin, plus le code TOTP s'il est actif), avec la même limitation des tentatives que la connexion. Sur une installation vierge, la restauration se fait depuis l'écran de premier lancement avec le **code de configuration**, qui est ensuite effacé : le compte admin vient de la sauvegarde.
- Rotation de la clé maîtresse : dans Sécurité, avec ré-authentification (la rotation transactionnelle existait depuis le ticket 03).
- Tests : `backup.test.ts` (module : aller-retour vers une installation vierge avec une autre clé, mauvaise phrase de passe, fichier altéré, fichier étranger sans aucune modification, sauvegarde ancienne migrée, sauvegarde plus récente refusée), `backup-api.test.ts` (ré-authentification, restauration par code de configuration puis connexion avec le mot de passe de la sauvegarde, clé d'API utilisable, sessions fermées, rotation avant et après redémarrage), parcours Playwright `sauvegarde.pw.ts` (deux binaires : téléchargement, puis restauration sur une instance vierge).
