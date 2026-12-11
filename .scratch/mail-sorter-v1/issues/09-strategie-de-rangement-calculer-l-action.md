# 09: Stratégie de rangement : calculer l'Action

**What to build:** À partir des Catégories retenues, le Profil calcule l'Action : dossier de destination ou « rester en place ». Référence : PRD §3.2, ticket de carte « Modèle de la Stratégie de rangement ».

**Blocked by:** 08 « Profil de décision : classer un email »

**Status:** ready-for-agent

- [ ] Gabarit de chemin par Catégorie, hérité du parent, surchargeable ; gabarit par défaut `{categorie}/{domaine}`
- [ ] Variables `{categorie}`, `{domaine}` (domaine enregistré via la Public Suffix List, alias de domaines), `{expediteur}` (nom affiché sinon adresse, caractères interdits nettoyés), `{annee}`, `{mois}`
- [ ] Priorité donnée par l'ordre de l'arbre ; cible « rester en place » possible
- [ ] Sous le seuil ou sans Catégorie : aucune Action, ou dossier de repli si configuré
- [ ] Le Dossier racine de la Boîte préfixe le chemin
- [ ] Tests table-driven couvrant multi-Catégories, parent/enfant, domaines composés (`.co.uk`), alias
