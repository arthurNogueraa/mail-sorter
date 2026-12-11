# Modèle de la Stratégie de rangement

Type: grilling
Status: resolved
Blocked by: —

## Question

Comment l'utilisateur exprime-t-il sa Stratégie de rangement ? À trancher : Catégories plates ou hiérarchiques ; gabarit de chemin (variables disponibles : Catégorie, domaine ou adresse de l'expéditeur, année…) ; résolution quand un email reçoit plusieurs Catégories (priorité, première correspondance, mots-clés IMAP pour les autres) ; comportement sous le seuil de confiance ou sans Catégorie ; création automatique des dossiers et normalisation des noms (domaine `news.amazon.fr` → `amazon.fr` ?). La Stratégie appartient-elle au Profil de décision ou à la Boîte ?

## Answer

Décidé avec l'utilisateur le 2026-12-11.

- **Propriétaire** : la Stratégie de rangement **appartient au Profil de décision**. Une Boîte ne peut fixer qu'un **Dossier racine** optionnel (ex. `Tri/`), préfixé à tous les chemins.
- **Catégories hiérarchiques** (ex. Pro > Factures). Le modèle vise une **feuille**. Il ne peut attribuer un **parent** qu'en repli, quand aucune de ses sous-Catégories ne convient. S'il attribue un parent et une de ses enfants, on ne garde que l'enfant.
- **Gabarit de chemin par Catégorie**. Par défaut, il est **hérité** du parent (`Pro/Factures/{domaine}`), et chaque Catégorie peut le **surcharger**. Le gabarit par défaut est `{categorie}/{domaine}`.
- **Variables** :
  - `{categorie}` ;
  - `{domaine}` : domaine enregistré de l'expéditeur, calculé avec la Public Suffix List (`news.amazon.fr` → `amazon.fr`, `mail.amazon.co.uk` → `amazon.co.uk`), avec des alias de domaines réglables dans le Profil ;
  - `{expediteur}` : nom affiché, sinon l'adresse, caractères interdits nettoyés ;
  - `{annee}` et `{mois}` : date de réception.
- **Plusieurs Catégories** : la **priorité est l'ordre de l'arbre** (réglé par glisser-déposer), et la première Catégorie attribuée l'emporte. Les autres sont gardées dans le journal et posées en mots-clés IMAP si le serveur les accepte.
- **Cible « rester en place »** : une Catégorie peut ne rien déplacer. Si c'est elle la plus prioritaire, l'email reste où il est.
- **Incertain** (aucune Catégorie, ou toutes sous le seuil) : aucune Action, la décision est seulement journalisée. Un **dossier de repli** optionnel par Profil (ex. `À trier`) est possible.
- **Dossiers créés à la demande**, au premier email qui en a besoin. Le Mode simulation affiche ceux qui seraient créés.
- **Conséquence pour le Banc d'essai** : la Stratégie étant dans le Profil, l'**exactitude de l'Action** se calcule pour chaque Profil comparé et peut devenir la métrique principale (voir [Métriques d'une Comparaison](03-metriques-multi-etiquettes.md)). Reste à décider s'il faut accorder un crédit partiel quand le modèle choisit le bon parent au lieu de la bonne feuille.
