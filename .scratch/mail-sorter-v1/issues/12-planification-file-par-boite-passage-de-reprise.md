# 12: Planification, file par Boîte, Passage de reprise

**What to build:** Les Passages se déclenchent seuls selon la Planification de chaque Boîte, dans une file d'exécution persistée qui garantit une connexion et un Passage à la fois par Boîte. Référence : PRD §3.1, tickets de carte « Cycle de traitement d'une Boîte » et « Limites de débit IMAP ».

**Blocked by:** 11 « Passage en Mode simulation et journal »

**Status:** done

- [x] Planification cron par Boîte (croner) ; tâches persistées en SQLite
- [x] Une connexion IMAP et une file par Boîte ; limite globale de Boîtes en parallèle (3 par défaut)
- [x] Si un Passage tourne encore, le créneau suivant de la même Boîte est sauté
- [x] Au démarrage, chaque Boîte qui a manqué un créneau fait un seul Passage de reprise
- [x] Pause globale (1 h, jusqu'à demain, indéfiniment) et reprise
- [x] Tests avec horloge simulée

## Comments

2026-12-11 : implémenté en TDD sur 4 seams validés : calcul des créneaux (pur), planificateur à horloge simulée, API Planification, binaire de bout en bout.
- **Créneaux** (`core/schedule.ts`, croner) : `validateCron`, `nextSlot` dans le fuseau réglé, `missedSlot`, `pauseUntil` (1 h, **demain 7 h heure locale** selon le calendrier, ou indéfinie).
- **Moteur** (choix validé) : une **boucle de tick**, toutes les 15 s par défaut (réglage dans l'app `scheduler.tickSeconds`), et croner pour les calculs. La précision est de l'ordre du tick, et le moteur supporte la mise en veille.
- **Planificateur** (`Scheduler`) :
  - file persistée dans la table `jobs` (`queued`, `running`, `done`, `failed`, `skipped`, `interrupted` ; types `scheduled`, `reprise`, `manual`) ;
  - au plus 3 Boîtes en parallèle et une seule tâche par Boîte ;
  - un créneau qui tombe pendant un Passage en cours est **sauté et tracé** ;
  - les créneaux manqués ne déclenchent qu'**un seul** Passage (`mailboxes.last_slot_at`) ;
  - au démarrage, les tâches `running` ou `queued` passent `interrupted`, et le premier tick fait le Passage de reprise (`reprise`) ;
  - la Pause globale est stockée en réglage et levée automatiquement à son échéance ; après la pause, un seul Passage a lieu ;
  - un Passage en échec (IMAP, Boîte non activée…) fait échouer la tâche avec son message.
- **Passage manuel** (`POST …/passages`) : il passe par la même file. Il est refusé en 409 si la Boîte a déjà une tâche en cours ou en file. Il n'est pas compté dans la limite de 3.
- **API** :
  - `schedule` d'une Boîte, `*/15 * * * *` par défaut et validée, avec `nextRunAt` dans la vue ;
  - `GET/PUT /api/settings/general` pour le fuseau horaire (Europe/Paris par défaut, fuseau inconnu refusé) ;
  - `GET /api/scheduler`, `POST /api/scheduler/pause { duration }` et `POST /api/scheduler/resume`.
- **Binaire** : il démarre le planificateur, avec reprise puis tick. Au SIGTERM, il attend au plus 10 s la fin d'un Passage en cours. Testé de bout en bout : une Boîte planifiée toutes les 2 s, avec un tick à 1 s, classe seule un email GreenMail.
- **Vérifications** : 203 `bun test`, 4 Playwright, Biome, `tsc` et Docker OK.
