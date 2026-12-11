# 13: Actions réelles et sortie du Mode simulation

**What to build:** Hors Mode simulation, les décisions sont exécutées : création du dossier à la demande puis déplacement de l'email. Référence : PRD §3.1, §3.2.

**Blocked by:** 12 « Planification, file par Boîte, Passage de reprise »

**Status:** ready-for-agent

- [ ] Le dossier de destination est créé s'il n'existe pas (création idempotente) ; les segments de l'Action sont joints avec le séparateur de la Boîte, qui est remplacé par `_` à l'intérieur d'un segment (ex. `edf.fr` → `edf_fr` sur un serveur à `.`)
- [ ] Déplacement par MOVE, avec repli COPY + UID EXPUNGE si MOVE est absent et UIDPLUS présent
- [ ] Un email qui n'est plus dans le Dossier surveillé au moment de l'Action est ignoré et journalisé « déplacé par l'utilisateur »
- [ ] En quittant le Mode simulation, l'UI propose d'appliquer tout ou partie des décisions simulées encore valables
- [ ] Un changement de Profil ou de Version ne s'applique qu'aux nouveaux emails
- [ ] Tests contre le serveur IMAP de test
