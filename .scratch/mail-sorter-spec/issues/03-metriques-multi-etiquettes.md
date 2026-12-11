# Métriques d'une Comparaison multi-étiquettes sur petits Jeux de données

Type: research
Status: resolved
Blocked by: —

## Question

Pour comparer des Profils de décision sur un Jeu de données étiqueté en multi-étiquettes (quelques dizaines à quelques centaines d'emails), quelles métriques afficher (exact match, Hamming loss, précision/rappel/F1 par Catégorie, micro et macro), et comment dire honnêtement si un Profil bat l'autre (test de McNemar apparié, intervalles par bootstrap, taille minimale de Jeu de données) ? Faut-il aussi mesurer l'exactitude de l'**Action** finale (le dossier obtenu) en plus des étiquettes ? Sortie : une recommandation sourcée, enregistrée dans `research/03-metriques-multi-etiquettes.md`.

## Answer

Détail et sources : [research/03-metriques-multi-etiquettes.md](../research/03-metriques-multi-etiquettes.md).

- **Métrique principale : exact match** (les Catégories prédites sont exactement les Catégories attendues). À côté, l'**exactitude de l'Action**, calculée sans étiquetage supplémentaire : l'Action attendue s'obtient en appliquant la Stratégie aux Catégories attendues. Dans le détail : micro et macro-F1, Jaccard, Hamming loss, et précision / rappel / F1 avec support pour chaque Catégorie.
- **Gagnant** : test de McNemar mid-p contre le meilleur Profil, correction de Holm, et écart avec son intervalle de confiance par bootstrap apparié. Si l'intervalle de l'écart contient 0, l'écran affiche « pas de différence démontrée ».
- **Taille du Jeu de données** : aucun verdict sous 50 emails, 100 au minimum, 200 à 300 pour départager des Profils proches. Limiter le nombre d'emails par expéditeur.
- **Variance des LLM** : la température 0 ne garantit pas le déterminisme. On évalue avec la température de production. On propose en option K passes, moyennées email par email, et on affiche un taux de stabilité.
- **À revoir** : si la Stratégie de rangement appartient au Profil (voir « Modèle de la Stratégie de rangement »), l'exactitude de l'Action peut devenir la métrique principale.
