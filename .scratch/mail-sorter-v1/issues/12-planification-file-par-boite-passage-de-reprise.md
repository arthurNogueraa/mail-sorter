# 12: Planification, file par Boîte, Passage de reprise

**What to build:** Les Passages se déclenchent seuls selon la Planification de chaque Boîte, dans une file d'exécution persistée qui garantit une connexion et un Passage à la fois par Boîte. Référence : PRD §3.1, tickets de carte « Cycle de traitement d'une Boîte » et « Limites de débit IMAP ».

**Blocked by:** 11 « Passage en Mode simulation et journal »

**Status:** ready-for-agent

- [ ] Planification cron par Boîte (croner) ; tâches persistées en SQLite
- [ ] Une connexion IMAP et une file par Boîte ; limite globale de Boîtes en parallèle (3 par défaut)
- [ ] Si un Passage tourne encore, le créneau suivant de la même Boîte est sauté
- [ ] Au démarrage, chaque Boîte qui a manqué un créneau fait un seul Passage de reprise
- [ ] Pause globale (1 h, jusqu'à demain, indéfiniment) et reprise
- [ ] Tests avec horloge simulée
