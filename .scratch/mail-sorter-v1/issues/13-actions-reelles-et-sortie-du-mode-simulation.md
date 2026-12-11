# 13: Actions réelles et sortie du Mode simulation

**What to build:** Hors Mode simulation, les décisions sont exécutées : création du dossier à la demande puis déplacement de l'email. Référence : PRD §3.1, §3.2.

**Blocked by:** 12 « Planification, file par Boîte, Passage de reprise »

**Status:** done

- [x] Le dossier de destination est créé s'il n'existe pas (création idempotente) ; les segments de l'Action sont joints avec le séparateur de la Boîte, qui est remplacé par `_` à l'intérieur d'un segment (ex. `edf.fr` → `edf_fr` sur un serveur à `.`)
- [x] Déplacement par MOVE, avec repli COPY + UID EXPUNGE si MOVE est absent et UIDPLUS présent (repli assuré par imapflow, non testé : GreenMail annonce MOVE)
- [x] Un email qui n'est plus dans le Dossier surveillé au moment de l'Action est ignoré et journalisé « déplacé par l'utilisateur »
- [x] En quittant le Mode simulation, l'UI propose d'appliquer tout ou partie des décisions simulées encore valables
- [x] Un changement de Profil ou de Version ne s'applique qu'aux nouveaux emails
- [x] Tests contre le serveur IMAP de test

## Comments

2026-12-11 : implémenté en TDD sur 3 seams validés : chemin IMAP (pur), API contre GreenMail, Playwright sortie de simulation.
- **Chemin** (`core/imap-path.ts`) : `imapPath` joint les segments avec le séparateur de la Boîte et remplace ce séparateur par `_` à l'intérieur d'un segment. `imapPathLevels` liste les niveaux à créer.
- **Exécuteur** (`applyInSelectedFolder`) : il agit sur le dossier déjà verrouillé par l'appelant, car reprendre le verrou bloquerait imapflow.
  - Il vérifie d'abord que l'email est toujours là, avec la même clé : sinon `moved_by_user`.
  - « rester en place » donne `kept`.
  - Il crée chaque niveau du dossier, de façon idempotente (`ALREADYEXISTS` ignoré), puis lance `messageMove` (UID).
  - **Le repli COPY + UID EXPUNGE est assuré par imapflow** (vérifié dans son code lors de la recherche IMAP). Il n'est pas testé ici, puisque GreenMail annonce MOVE (choix validé).
- **Passage hors simulation** : l'Action est appliquée juste après la décision. Statuts du journal : `applied` (avec `destination`), `kept`, `moved_by_user`, `failed` (avec l'erreur). Migration `0009_actions` : `destination` et `applied_at`.
- **Sortie de simulation** :
  - `GET /api/mailboxes/:id/simulated` : décisions simulées, avec `stillValid` (email encore dans son Dossier surveillé, même clé) ;
  - `POST /api/mailboxes/:id/apply-simulated { ids? }` : sans `ids`, toutes les décisions sont appliquées, sinon la sélection. Le résumé compte `applied`, `kept`, `movedByUser` et `failed` ;
  - ces deux routes passent par la file de la Boîte, pour garder une seule connexion IMAP à la fois ;
  - c'est **l'Action enregistrée** qui s'applique : une nouvelle Version du Profil ne la recalcule pas (testé).
- **UI** : case « Mode simulation » sur la carte Boîte. Quand on la décoche, un panneau « Décisions simulées à appliquer » s'ouvre, avec les emails encore valables cochés et ceux déplacés entre-temps désactivés. Boutons « Appliquer la sélection » et « Ne rien appliquer ». Le résultat s'affiche, par exemple « 1 email rangé ».
- **Changement de Profil ou de Version** : seuls les nouveaux emails sont concernés, grâce au registre (ticket 11) et à l'Action enregistrée.
- **Tests** :
  - le helper GreenMail côté Playwright encode le sujet en RFC 2047 ; un en-tête brut en UTF-8 était relu de travers par la boîte ;
  - 210 `bun test` et 5 Playwright, Biome, `tsc` et Docker OK.
