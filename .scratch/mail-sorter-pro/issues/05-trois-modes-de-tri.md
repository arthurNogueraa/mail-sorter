# 05: Trois modes de tri par Boîte

**What to build:** Chaque Boîte a un mode clairement visible et modifiable : Simulation, Avec validation ou Automatique, avec sa fréquence de tri en langage clair. En Automatique, les emails sont rangés à heures fixes sans aucune action ; les incertains restent en place et vont dans « À vérifier ».

**Blocked by:** None (can start immediately)

**Status:** done

- [x] Choix du mode dans la Boîte, l'assistant de premier lancement et ⌘K ; le mode est visible partout où la Boîte apparaît
- [x] Passage Simulation → Automatique : proposition d'appliquer ce qui a été simulé (comportement actuel conservé)
- [x] Fréquence lisible (« toutes les 15 minutes », « chaque heure »…) au lieu d'une expression cron, cron gardé en avancé
- [x] Boîtes existantes : la simulation reste simulation, le tri réel devient Automatique (migration)
- [x] Tests serveur et e2e

## Comments

**Réalisation (12/12/2026)**
- Données : colonne `mode` (`simulation` | `review` | `auto`, migration 0018). Les Boîtes existantes en tri réel deviennent « auto », la simulation reste simulation. L'ancienne colonne `simulation` est tenue à jour (vraie sauf en Automatique) : une base ramenée à une version précédente ne déplacera donc rien sans accord. L'API accepte `mode` et, pour compatibilité, l'ancien `simulation` (vrai donne « simulation », faux donne « auto »).
- Passage : seul le mode Automatique applique les Actions. En mode Avec validation, la décision est enregistrée avec le statut `proposed`, sans rien déplacer (file de validation : ticket 06). En Automatique, un email incertain reste en place et apparaît dans « À vérifier », comme décidé par l'utilisateur.
- Interface :
  - Carte Boîte : sélecteur à trois boutons avec une phrase d'explication, et fréquence en langage clair (5, 15 ou 30 min, chaque heure, toutes les 3 h, chaque jour à 8 h, à 8 h et 18 h). La saisie d'une expression cron reste possible via « Personnalisée (cron)… ».
  - En quittant la simulation, la proposition d'appliquer les décisions simulées encore valables est conservée.
  - Assistant de premier lancement : choix du mode à l'activation, simulation conseillée par défaut.
  - Palette ⌘K : « <Boîte> : passer en <mode> ».
  - Le mode s'affiche sur la carte (pastille) et dans l'Activité.
- Glossaire : « Mode de tri » et « Proposition » remplacent « Mode simulation ».
- Tests : serveur (`modes.test.ts` : choix et compatibilité, Avec validation qui propose sans déplacer, Automatique qui range) ; e2e mis à jour (sortie de simulation via le sélecteur, premier lancement, Activité).
