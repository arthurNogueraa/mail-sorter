# 05: Trois modes de tri par Boîte

**What to build:** Chaque Boîte a un mode clairement visible et modifiable : Simulation, Avec validation ou Automatique, avec sa fréquence de tri en langage clair. En Automatique, les emails sont rangés à heures fixes sans aucune action ; les incertains restent en place et vont dans « À vérifier ».

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Choix du mode dans la Boîte, l'assistant de premier lancement et ⌘K ; le mode est visible partout où la Boîte apparaît
- [ ] Passage Simulation → Automatique : proposition d'appliquer ce qui a été simulé (comportement actuel conservé)
- [ ] Fréquence lisible (« toutes les 15 minutes », « chaque heure »…) au lieu d'une expression cron, cron gardé en avancé
- [ ] Boîtes existantes : la simulation reste simulation, le tri réel devient Automatique (migration)
- [ ] Tests serveur et e2e
