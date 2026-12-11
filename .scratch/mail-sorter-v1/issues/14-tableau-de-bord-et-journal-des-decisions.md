# 14: Tableau de bord et journal des décisions

**What to build:** L'administrateur voit d'un coup d'œil l'état de ses Boîtes et peut parcourir, comprendre et annuler les décisions. Référence : PRD §3.5, ticket de carte « Suivi de l'activité ».

**Blocked by:** 07 « Écrans Fournisseurs et Boîtes », 13 « Actions réelles et sortie du Mode simulation »

**Status:** done

- [x] Tableau de bord : une carte par Boîte (Profil actif, mode, dernier et prochain Passage, alertes), compteurs du jour, dernières décisions
- [x] Journal filtrable par Boîte, Catégorie, Action, statut, période, expéditeur ou sujet
- [x] Détail d'une décision : scores, justification, Version de Profil, prompt envoyé (masqué si l'option est active), durée
- [x] Annulation : l'email revient dans son dossier d'origine s'il est encore à destination ; il est marqué « annulé » et n'est plus jamais retraité
- [x] Rétention du journal 90 jours (réglable)
- [x] Tests Playwright du journal et de l'Annulation

## Comments

2026-12-11 : implémenté en TDD sur 4 seams (API journal, détail et tableau de bord ; Annulation contre GreenMail ; rétention à horloge simulée ; Playwright). Choix consignés dans `docs/decisions.md`.
- **API** :
  - `GET /api/decisions` : filtres `mailboxId`, `category` (`json_each`), `action` (`stay` ou premier dossier), `status`, `from`/`to` (jour inclus), `q` (expéditeur ou sujet), avec le nom de la Boîte ;
  - `GET /api/decisions/:id` : scores, justification, Version, durée, prompt système reconstruit depuis la Version et message envoyé stocké ;
  - `GET /api/dashboard` : une carte par Boîte (Profil, mode, dernier et prochain Passage, alertes), compteurs du jour depuis minuit dans le fuseau réglé, et les 5 dernières décisions du jour.
- **Annulation** (`POST /api/decisions/:id/undo`, via la file de la Boîte) :
  - réservée aux Actions `applied` ;
  - elle retrouve l'email par l'UID de destination (COPYUID enregistré au déplacement) et vérifie sa clé, puis le remet dans son dossier d'origine ;
  - la décision passe `undone`, et l'email reste dans le registre, donc il n'est jamais retraité (testé) ;
  - elle est refusée en 409 si l'email a quitté le dossier de destination.
- **Rétention** :
  - `runMaintenance` purge, à chaque tick, les décisions plus anciennes que `journal.retentionDays` (90 jours par défaut) ;
  - réglage dans `/api/settings/general` (de 7 à 3650 jours) ;
  - le registre « déjà traité » n'est jamais purgé.
- **Migration `0010_journal`** : `prompt`, `destination_uid`, `destination_uid_validity`, `undone_at`.
- **UI** :
  - le Tableau de bord est l'accueil : Aujourd'hui, une carte par Boîte, dernières décisions, rafraîchissement toutes les 30 s ;
  - écran Journal : filtres, tableau des décisions, détail avec scores, prompt système, message envoyé, puis « Annuler l'Action » et « Confirmer l'Annulation ».
- **Vérifications** : 219 `bun test`, 6 Playwright, Biome, `tsc` et Docker OK.
