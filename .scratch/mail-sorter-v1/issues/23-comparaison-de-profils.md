# 23: Comparaison de Profils

**What to build:** L'administrateur compare plusieurs Profils sur un Jeu de données et obtient un verdict honnête. Référence : PRD §3.4, tickets de carte « UX du Banc d'essai » et « Métriques d'une Comparaison ».

**Blocked by:** 22 « Jeux de données et étiquetage »

**Status:** ready-for-agent

- [ ] Exécution de N Versions de Profil sur un Jeu de données, via la file et les limites de débit ; réponses mises en cache par (Version, email, passe)
- [ ] Exemples épinglés exclus de l'évaluation du Profil qui les utilise
- [ ] Métrique principale : exactitude de l'Action ; aussi exact match, micro et macro-F1, score hiérarchique (½ point pour un parent correct)
- [ ] Verdict : Wilson, McNemar mid-p avec Holm, bootstrap apparié ; aucun verdict sous 50 emails, avertissement sous 100
- [ ] Cartes de chaleur F1 par Catégorie × Profil et matrice Action attendue × obtenue
- [ ] Arbres de Catégories différents : comparaison sur l'Action, Catégories absentes grisées, avertissement
- [ ] Coût et latence par Profil
- [ ] Tests unitaires des métriques sur des jeux connus
