# 23: Comparaison de Profils

**What to build:** L'administrateur compare plusieurs Profils sur un Jeu de données et obtient un verdict honnête. Référence : PRD §3.4, tickets de carte « UX du Banc d'essai » et « Métriques d'une Comparaison ».

**Blocked by:** 22 « Jeux de données et étiquetage »

**Status:** done

- [x] Exécution de N Versions de Profil sur un Jeu de données, via la file et les limites de débit ; réponses mises en cache par (Version, email, passe)
- [x] Exemples épinglés exclus de l'évaluation du Profil qui les utilise
- [x] Métrique principale : exactitude de l'Action ; aussi exact match, micro et macro-F1, score hiérarchique (½ point pour un parent correct)
- [x] Verdict : Wilson, McNemar mid-p avec Holm, bootstrap apparié ; aucun verdict sous 50 emails, avertissement sous 100
- [x] Cartes de chaleur F1 par Catégorie × Profil et matrice Action attendue × obtenue
- [x] Arbres de Catégories différents : comparaison sur l'Action, Catégories absentes grisées, avertissement
- [x] Coût et latence par Profil
- [x] Tests unitaires des métriques sur des jeux connus

## Comments

- Statistiques dans `core/metrics.ts`, en fonctions pures, testées sur les valeurs de la note de recherche : Wilson à 95 % (80/100 → 71 %–87 %), McNemar mid-p (table 5/0 → 0,031, 8/2 → 0,065…), Holm, bootstrap apparié de Koehn avec une **graine fixe** (résultats reproductibles), exact match, micro et macro-F1, précision, rappel, F1 et support par Catégorie, score hiérarchique.
- Score hiérarchique : 1 point par Catégorie attendue trouvée, ½ point si seul son parent l'est, divisé par le plus grand des deux ensembles. Une Catégorie en trop coûte donc. L'email sans Catégorie attendue ni prédite vaut 1.
- Verdict sur l'**exactitude de l'Action**. Chaque Profil est comparé au meilleur (McNemar mid-p corrigé par Holm, plus l'écart et son intervalle par bootstrap). Un gagnant n'est désigné que si **tous** les écarts sont démontrés (p de Holm < 0,05 et borne basse de l'écart > 0). Sinon : « Pas de différence démontrée ». Pas de verdict sous 50 emails, et un avertissement sous 100.
- Exemples épinglés : exclus de l'évaluation **pour tous** les Profils comparés (et pas seulement pour celui qui les utilise), afin de garder des paires d'emails identiques, condition du test de McNemar. Leur nombre est affiché.
- Exécution : tâche de fond, 4 emails à la fois, limiteur du Fournisseur et budget vérifiés. Réponses mises en **cache** par (Profil, Version, email, passe), avec les scores (pour le ticket 24), le coût (annoncé ou d'après la table de prix, inconnu signalé « incomplet ») et la latence. Une erreur passagère n'est pas mise en cache. Une Comparaison en cours lors d'un redémarrage est marquée « interrompue » : la relancer réutilise le cache.
- Métriques **recalculées à chaque lecture** : corriger une étiquette met les résultats à jour sans rappeler le modèle.
- Action attendue = Stratégie du Profil de référence du Jeu appliquée aux étiquettes. Action obtenue = Stratégie de la Version comparée. Une décision en échec laisse l'email en place. Arbres de Catégories différents : la comparaison porte sur l'Action, et les Catégories absentes sont grisées (« — ») et listées en avertissement.
- UI (variante C) : verdict en une phrase en tête, tableau des scores (IC de Wilson, exact match, F1, score hiérarchique, échecs, coût, latence), carte de chaleur F1 par Catégorie × Profil (une seule teinte, lisible par les daltoniens), et matrice Action attendue × obtenue, avec la diagonale encadrée.
- Tests : `metrics.test.ts` (18 cas), `comparisons.test.ts` (gagnant net, cache vérifié par le nombre de requêtes, épinglés exclus, pas de verdict sous 50, arbres différents), parcours Playwright `comparaison.pw.ts`.
