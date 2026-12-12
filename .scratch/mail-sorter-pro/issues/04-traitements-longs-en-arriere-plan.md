# 04: Traitements longs en arrière-plan

**What to build:** « Trier maintenant », l'Aperçu et les imports du Banc d'essai démarrent une tâche de fond : l'app reste utilisable, on voit la progression (x sur y), on peut annuler, et le résultat arrive tout seul.

**Blocked by:** 01 « Plus jamais d'écran blanc », 03 « Loaders et états de chargement »

**Status:** ready-for-agent

- [ ] Les trois traitements répondent tout de suite et exposent une progression
- [ ] Le serveur reste réactif pendant un gros import (le travail cède la main régulièrement)
- [ ] Annulation propre (l'état reste cohérent)
- [ ] Indicateur global des tâches en cours dans la coquille
- [ ] Tests : l'API répond pendant un traitement de plusieurs centaines d'emails
