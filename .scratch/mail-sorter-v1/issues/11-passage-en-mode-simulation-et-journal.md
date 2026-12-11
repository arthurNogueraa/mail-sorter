# 11: Passage en Mode simulation et journal

**What to build:** Un Passage lancé à la main sur une Boîte lit les nouveaux emails de ses Dossiers surveillés, les fait classer par le Profil actif et journalise chaque décision sans rien déplacer. Référence : PRD §3.1, ticket de carte « Cycle de traitement d'une Boîte ».

**Blocked by:** 05 « Boîtes IMAP », 09 « Stratégie de rangement : calculer l'Action »

**Status:** done

- [x] L'activation fixe un point de départ : seuls les emails arrivés ensuite sont candidats
- [x] Les nouveaux emails sont repérés par UID et leur enveloppe lue par FETCH (pas de `SEARCH HEADER Message-ID`)
- [x] Registre local (Message-ID, empreinte, UID/UIDVALIDITY) : un email n'est jamais retraité
- [x] Plafond par Passage (50 par défaut) respecté ; le reste attend le Passage suivant
- [x] Chaque décision est journalisée : Catégories, scores, justification, Action prévue, Version de Profil, durée
- [x] Tests contre le serveur IMAP de test

## Comments

2026-12-11 : implémenté en TDD sur 3 seams validés : API du Passage contre GreenMail et le faux LLM, clé de registre (pure), commande CLI.
- **Clé de registre** (`emailKey`, dans `core`) : `mid:<message-id>` normalisé (sans chevrons, en minuscules). À défaut, `fp:<sha256>` de l'expéditeur, de la date, du sujet et de la taille.
- **Schéma** (migration `0007_passages`) :
  - `mailboxes.active`, `simulation` (vrai par défaut) et `passage_limit` (50 par défaut, réglable de 1 à 500) ;
  - `folder_cursors` (Dossier surveillé, UIDVALIDITY, prochain UID) ;
  - `processed_emails` (registre `decided` / `failed`) ;
  - `decisions` (journal) et `mailbox_events`.
- **Activation** (`POST /api/mailboxes/:id/activate`) : fixe le curseur de chaque Dossier surveillé à son UIDNEXT actuel.
- **Passage** (`POST /api/mailboxes/:id/passages`) :
  - recherche par UID à partir du curseur (`n:*`, filtré, car IMAP renvoie toujours le dernier message), puis lecture par FETCH de l'enveloppe et de la source, sans `SEARCH HEADER` ;
  - le plafond est partagé entre les dossiers, et le reste est compté en « en attente » ;
  - un email déjà présent au registre est compté « déjà traité », même s'il apparaît dans un autre dossier ;
  - décision par le moteur, puis Action calculée avec le Dossier racine. **Rien n'est déplacé** : le statut est `simulated` ;
  - un appel LLM en échec donne une décision `failed` avec l'erreur, et le registre marque l'email `failed`. Les réessais arriveront au ticket 15 ;
  - si l'UIDVALIDITY a changé, le point de départ est réinitialisé, un événement `uidvalidity-reset` est enregistré, et le résumé le signale. Le registre empêche tout retraitement ;
  - un Passage sans activation ou sans Profil actif est refusé en 409.
- **Journal** (`GET /api/mailboxes/:id/decisions`), du plus récent au plus ancien : sujet, expéditeur, dossier, UID, Catégories retenues avec leur chemin, scores, justification, Action prévue, Version de Profil, modèle, durée, erreur.
- **Connexion IMAP factorisée** : `openImap` (TLS, STARTTLS, épinglage) est réutilisée par le test de connexion et par le Passage.
- **CLI** : `mail-sorter mailboxes activate <id>` et `mailboxes passage <id>` affichent le résumé et une ligne par email (testé sur le binaire avec GreenMail).
- **Tests** : comptes GreenMail dédiés par test (`GREENMAIL_ACCOUNTS`). Pour changer l'UIDVALIDITY, on renomme puis on recrée le dossier, car GreenMail coupe la connexion quand on supprime un dossier non vide.
- **Vérifications** : 189 `bun test`, 4 Playwright, Biome, `tsc` et Docker OK. Aucun conteneur GreenMail ne reste actif.
