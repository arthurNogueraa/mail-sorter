# 06: File de validation

**What to build:** En mode Avec validation, chaque déplacement proposé attend dans Activité (« À valider ») ; l'utilisateur l'accepte, le refuse ou le range ailleurs, un par un ou en lot, au clavier aussi. Une notification signale les nouvelles propositions.

**Blocked by:** 05 « Trois modes de tri »

**Status:** done

- [x] Les décisions proposées sont gardées sans rien déplacer, avec leur « Pourquoi »
- [x] Accepter / refuser / ranger ailleurs, unitaire et en lot ; refuser compte comme une correction (« laisser »)
- [x] Une proposition dont l'email a bougé entre-temps est signalée, jamais appliquée à l'aveugle
- [x] Compteur dans la barre latérale et notification système (app installée)
- [x] Tests serveur et e2e

## Comments

**Réalisation (12/12/2026)**
- En mode Avec validation, seuls les **déplacements** deviennent des Propositions (statut `proposed`). « Rester en place » et « À vérifier » n'ont rien à valider : ils suivent le comportement habituel.
- Accepter (`POST /api/proposals/accept`) rejoue l'Action **enregistrée** au moment de la décision. Le mécanisme est celui de la sortie de simulation, généralisé : l'email est vérifié par sa clé avant tout déplacement. S'il a été déplacé entre-temps, rien n'est fait et la décision passe en « déplacée à la main » (compteur `movedByUser`). Une Proposition déjà traitée est ignorée (`stale`).
- Refuser (`POST /api/proposals/reject`) est une Correction « laisser dans la boîte » : l'email ne bouge pas et devient un exemple du Profil, comme « Ranger ailleurs ». Ranger ailleurs reste possible sur une Proposition.
- Interface :
  - Activité : vue « À valider » avec compteur, barre « Tout accepter / Tout refuser » sur la vue, boutons Accepter (A) et Refuser (R) dans le panneau, touches a/r, et une pastille avec le nombre de Propositions sur « Activité » dans la barre latérale.
  - Les compteurs de la barre latérale se rafraîchissent dès qu'une Proposition ou une Correction est traitée.
- App installée : notification système « N emails à valider dans <Boîte> » après un Passage qui en a proposé.
- Tests : serveur (`modes.test.ts` : accepter, refuser, email déplacé à la main entre-temps, Proposition déjà traitée) ; e2e `validation.pw.ts` (compteur, A au clavier, Refuser, Tout accepter, emails dans la Boîte).
