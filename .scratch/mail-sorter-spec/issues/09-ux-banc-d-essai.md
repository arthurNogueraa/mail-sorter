# UX du Banc d'essai : étiquetage et Comparaison

Type: prototype
Status: resolved
Blocked by: 03, 04, 05

## Question

À quoi ressemblent, et comment se comportent, l'écran d'étiquetage d'un Jeu de données (import depuis une Boîte ou des fichiers, étiquetage multi-Catégories rapide au clavier, pré-étiquetage par un Profil puis correction) et l'écran de résultats d'une Comparaison (métriques retenues, matrice de confusion, emails en désaccord, coût et latence par Profil, désignation du gagnant) ? Que se passe-t-il quand les Profils comparés n'ont pas les mêmes Catégories ? Les Catégories étant hiérarchiques, l'étiquetage se fait dans un arbre, et il faut décider si un parent correct au lieu de la feuille attendue vaut un crédit partiel. Métrique principale : exact match des étiquettes ou exactitude de l'Action (la Stratégie est dans le Profil, voir [Modèle de la Stratégie de rangement](04-strategie-de-rangement.md)) ? Le Banc d'essai **propose aussi des seuils calibrés** par Catégorie pour un Profil (méthode et présentation à définir) et gère les **exemples épinglés**, exclus de l'évaluation du Profil qui les utilise (voir [Contenu d'un Profil de décision](05-contenu-profil-de-decision.md)). Livrable : un prototype d'UI jetable, lié depuis ce ticket.

## Answer

Décidé avec l'utilisateur le 2026-12-11, d'après le prototype jetable [prototypes/banc-d-essai-PROTOTYPE.html](../prototypes/banc-d-essai-PROTOTYPE.html) (variantes A, B, C via `?variant=`). Le projet n'est pas encore un dépôt git, donc le prototype reste dans `prototypes/` et non sur une branche.

- **Variante retenue : C pour les deux écrans.**
  - **Étiquetage en tableur** : une ligne par email, une colonne par Catégorie, colonnes groupées selon l'arbre (dont l'ordre est la priorité), cases à cocher, colonne « Action attendue » recalculée en direct.
  - **Résultats en cartes de chaleur** : F1 par Catégorie × Profil, matrice « Action attendue × Action obtenue » par Profil, verdict en une phrase en tête.
- **Métrique principale : exactitude de l'Action** (le bon dossier final). La Stratégie étant dans le Profil, c'est le Profil entier qui est comparé. L'exact match des Catégories, le micro et macro-F1 s'affichent à côté. Méthode du verdict reprise de [Métriques d'une Comparaison](03-metriques-multi-etiquettes.md) : Wilson, McNemar mid-p avec Holm, bootstrap apparié, pas de verdict sous 50 emails.
- **Crédit partiel** : pas dans le verdict, qui reste binaire. Un **score hiérarchique** (parent correct au lieu de la feuille = ½ point) s'affiche en complément.
- **Arbres de Catégories différents** : la Comparaison se fait sur l'Action, qui reste comparable. Les Catégories absentes d'un Profil sont grisées et un avertissement liste les écarts.
- **Seuils calibrés** : un tableau précision / rappel par seuil et par Catégorie, avec un seuil proposé (le plus petit donnant une précision ≥ 90 %). Le bouton **Appliquer** crée une nouvelle Version du Profil avec ces seuils.
- **Pré-étiquetage** : **optionnel**, avec le Profil de son choix. Les suggestions restent distinctes des étiquettes et ne comptent qu'une fois validées.
- **Passes** : K = 1 par défaut. K = 3 est proposé quand le verdict est « pas de différence démontrée », avec un taux de stabilité. Les réponses sont mises en cache par (Version de Profil, email, passe).
- **Import dans un Jeu de données** :
  - depuis une Boîte, par dossier et période, avec un plafond par expéditeur ;
  - par recherche dans une Boîte ;
  - depuis le **journal des décisions** (erreurs, cas incertains) : c'est la boucle d'amélioration ;
  - depuis des fichiers `.eml` / `.mbox`.
