# 24: Seuils calibrés et passes multiples

**What to build:** Le Banc d'essai propose des seuils de confiance calibrés et mesure la stabilité d'un Profil. Référence : PRD §3.4.

**Blocked by:** 23 « Comparaison de Profils »

**Status:** done

- [x] Tableau précision / rappel par seuil et par Catégorie, seuil proposé = plus petit seuil donnant une précision ≥ 90 %
- [x] « Appliquer » crée une nouvelle Version du Profil avec ces seuils
- [x] K = 3 passes proposées quand le verdict est « pas de différence démontrée » ; score moyen par email et taux de stabilité affichés

## Comments

- La calibration utilise les **scores bruts** mis en cache par la Comparaison (première passe), sans nouvel appel au modèle. Pour chaque Catégorie de la Version comparée, on calcule la précision, le rappel et le nombre d'emails retenus sur la grille 0,05 à 0,95 (pas de 0,05). Le seuil proposé est le plus petit dont la précision atteint au moins 90 %, avec au moins un email retenu : c'est le meilleur rappel à précision tenue. Sinon, « aucun ».
- « Appliquer » : nouvelle Version du Profil, partant de la Version **courante**, avec les seuils par Catégorie remplacés. Présélection : les Catégories dont le seuil proposé diffère du seuil actuel. Catégorie inconnue ou seuil hors de 0–1 refusés.
- Passes multiples : « Relancer avec 3 passes » n'est proposé que si le verdict est « pas de différence démontrée ». La relance porte sur les mêmes Versions, et les réponses déjà en cache (passe 1) sont réutilisées.
  - L'exactitude affichée est le **score moyen par email** sur les passes, avec un intervalle par bootstrap (Wilson suppose du 0/1).
  - Le verdict (McNemar) se fait sur le **vote majoritaire** des passes ; une égalité compte comme fausse, par prudence.
  - Les métriques par Catégorie utilisent les Catégories retenues par la majorité des passes.
  - Le taux de stabilité est la part des emails dont toutes les passes donnent la même Action.
- Tests : `calibration.test.ts` (core), `comparisons.test.ts` (seuil proposé à 0,55 sur un cas gradué, application en nouvelle Version, refus d'une Catégorie inconnue, 3 passes avec un modèle instable), parcours Playwright `comparaison.pw.ts` (application des seuils, relance en 3 passes avec la stabilité affichée).
