# 04: Traitements longs en arrière-plan

**What to build:** « Trier maintenant », l'Aperçu et les imports du Banc d'essai démarrent une tâche de fond : l'app reste utilisable, on voit la progression (x sur y), on peut annuler, et le résultat arrive tout seul.

**Blocked by:** 01 « Plus jamais d'écran blanc », 03 « Loaders et états de chargement »

**Status:** done

- [x] Les trois traitements répondent tout de suite et exposent une progression
- [x] Le serveur reste réactif pendant un gros import (le travail cède la main régulièrement)
- [x] Annulation propre (l'état reste cohérent)
- [x] Indicateur global des tâches en cours dans la coquille
- [x] Tests : l'API répond pendant un traitement de plusieurs centaines d'emails

## Comments

**Réalisation (12/12/2026)**
- Serveur : `TaskService` (en mémoire). « Trier maintenant », l'Aperçu et les imports (fichiers, Boîte, recherche) répondent `202` avec la tâche. Routes : `GET /api/tasks`, `GET /api/tasks/:id`, `POST /api/tasks/:id/cancel`. Une tâche terminée reste visible 15 min.
- Chaque travail reçoit un contrôle : progression (`x sur y`), signal d'arrêt et `breathe()` pour rendre la main au serveur. Le Passage vérifie l'arrêt avant chaque email : ce qui est trié reste trié, et le curseur du dossier n'avance que pour les emails traités, donc le prochain Passage reprend là où il s'était arrêté (`cancelled: true`, `remaining`). Les imports récupèrent les emails par lots de 25 et analysent un gros `.mbox` en rendant la main tous les 20 emails.
- Correction trouvée par les tests : deux clics rapprochés sur « Trier maintenant » pouvaient lancer deux tâches. La route refuse maintenant aussi une tâche de tri déjà lancée mais pas encore en file.
- Interface : `followTask()` suit la tâche et renvoie son résultat comme une réponse ordinaire. `TaskProgress` affiche le loader, « x sur y », une barre (indéterminée si le total est inconnu) et « Arrêter ». La barre latérale liste les tâches en cours depuis n'importe quel écran, avec « Arrêter ». L'envoi de fichiers passe par `apiForm()`, sans exception.
- Tests : serveur (`tasks.test.ts` : réponse 202 immédiate, progression, refus du doublon, API disponible pendant le tri, arrêt puis reprise ; `datasets.test.ts` : `.mbox` de 400 emails avec progression intermédiaire observée) ; e2e `tri-en-arriere-plan.pw.ts` (progression, navigation pendant le tri, arrêt depuis la barre latérale). Les harnais de test suivent les tâches.
- Limite assumée : une tâche ne survit pas à un redémarrage du serveur (l'interface l'indique). Le travail déjà fait, lui, est enregistré au fur et à mesure.
