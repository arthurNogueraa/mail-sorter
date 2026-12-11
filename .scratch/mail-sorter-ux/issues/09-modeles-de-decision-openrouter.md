# 09: Modèles de décision OpenRouter

**What to build:** Le choix du modèle ne propose que des modèles de décision d'OpenRouter, en s'appuyant sur leur classement par catégorie (https://openrouter.ai/rankings/decisions#top-models-by-category), pour que l'utilisateur choisisse parmi des modèles éprouvés pour décider.

**Blocked by:** 08 « Premier lancement » (demande de l'utilisateur : après la refonte UX)

**Status:** done

- [x] Source du classement déterminée (API OpenRouter, page de classement ou liste maintenue) et documentée
- [x] Seuls ces modèles sont proposés dans les Profils et l'assistant de premier lancement (par défaut ; les autres Fournisseurs passent en option avancée, choix de l'utilisateur)
- [x] Comportement défini pour les Profils existants qui utilisent un autre modèle

## Comments

**Recherche (12/12/2026)**
- Chez OpenRouter, « decisions » est un **type de sortie** : des modèles spécialisés qui classent, notent ou étiquettent (Jev, Decider, d1, Gemini Decision…). Ils ne passent pas par l'API de chat mais par **`POST /api/alpha/decisions`** (chemin « alpha ») : `{ model, state, questions }`, chaque question `noul` (oui/non), `choice` ou `score` ; réponse `answers` avec probabilités et `usage.cost`. **Aucun texte d'explication.** Facturés surtout à l'entrée (ex. Jev 1.14 : 0,042 $ par million de jetons).
- Catalogue : `GET /api/v1/models?output_modalities=decisions`. La page https://openrouter.ai/rankings/decisions classe par **usage** (requêtes), pas par qualité, et n'a pas d'API. Signal de qualité : `GET /api/v1/benchmarks?source=artificial-analysis&task_type=decision` (`decision_index` 0-100, attribution requise).

**Choix de l'utilisateur** : OpenRouter décisions par défaut, autres Fournisseurs en option avancée ; une question oui/non par Catégorie ; « Pourquoi » rédigé à partir des probabilités ; catalogue trié par qualité.

**Réalisation**
- Nouveau type de Fournisseur `openrouter-decisions` (adresse par défaut `https://openrouter.ai`). Client dédié : catalogue « decisions » trié par `decision_index` (décroissant) puis ordre du catalogue ; indice facultatif (la liste reste utilisable si l'API benchmarks échoue) ; le premier est **recommandé**.
- `core` : `buildDecisionsQuery` (une question `noul` par Catégorie, clés `c1`, `c2`… car l'API limite les clés à 64 caractères ; l'« état » contient l'email, les consignes et les Exemples épinglés), `scoresFromAnswers` (une question refusée compte pour 0, jamais pour « non »), `explainScores` (« Pro > Factures à 95 % (seuil 60 %). »). La décision garde la même forme qu'avec les autres modèles : seuils, calibration, Banc d'essai, Corrections et « À vérifier » sont inchangés.
- Profils existants sur un autre Fournisseur : ils continuent de fonctionner (option avancée), rien n'est migré de force.
- Interface : « OpenRouter : modèles de décision (recommandé) » en premier et par défaut, les autres types sous « Avancé » ; listes de modèles avec nom, qualité et « recommandé ».

**À vérifier en réel (clé OpenRouter nécessaire)** : le chemin alpha et la forme exacte des réponses ; le nom du champ qui porte l'identifiant du modèle dans l'API benchmarks (le client accepte `model`, `model_id`, `id`, `slug` ou `permaslug`) ; l'acceptation d'emails longs (aucune limite documentée). Les tests utilisent un faux serveur qui suit la documentation.
