# 09: Stratégie de rangement : calculer l'Action

**What to build:** À partir des Catégories retenues, le Profil calcule l'Action : dossier de destination ou « rester en place ». Référence : PRD §3.2, ticket de carte « Modèle de la Stratégie de rangement ».

**Blocked by:** 08 « Profil de décision : classer un email »

**Status:** done

- [x] Gabarit de chemin par Catégorie, hérité du parent, surchargeable ; gabarit par défaut `{categorie}/{domaine}`
- [x] Variables `{categorie}`, `{domaine}` (domaine enregistré via la Public Suffix List, alias de domaines), `{expediteur}` (nom affiché sinon adresse, caractères interdits nettoyés), `{annee}`, `{mois}`
- [x] Priorité donnée par l'ordre de l'arbre ; cible « rester en place » possible
- [x] Sous le seuil ou sans Catégorie : aucune Action, ou dossier de repli si configuré
- [x] Le Dossier racine de la Boîte préfixe le chemin
- [x] Tests table-driven couvrant multi-Catégories, parent/enfant, domaines composés (`.co.uk`), alias

## Comments

2026-12-11 : implémenté en TDD sur 3 seams validés : calcul de l'Action (`core`, table de cas), validation des gabarits (`core`), commande `classify`.
- **Modèle** : `CategoryDef.target` vaut `{ kind: "template", template }` ou `{ kind: "stay" }` ; absent, il est hérité. `ProfileContent.strategy` contient `defaultTemplate` (`{categorie}/{domaine}`), `fallbackFolder` et `domainAliases`. Un Profil sans Stratégie reçoit la Stratégie par défaut, et le contenu stocké est normalisé.
- **Héritage** (choix validé) : sans gabarit propre, une Catégorie prend celui de son ancêtre le plus proche, sinon le gabarit par défaut. `{categorie}` vaut le chemin complet, donc `Pro/Factures/edf.fr`. « Rester en place » s'hérite aussi.
- **`computeAction`** :
  - la première Catégorie retenue dans l'ordre de l'arbre décide ;
  - si sa cible est « rester en place », l'email ne bouge pas, même si une autre Catégorie l'aurait déplacé ;
  - sans Catégorie retenue, l'email reste en place, ou part dans le dossier de repli ;
  - le Dossier racine de la Boîte préfixe le chemin.
- **Variables** :
  - `{domaine}` : domaine enregistré via la Public Suffix List (`tldts`), avec alias, par exemple `news.lemonde.fr` → `lemonde.fr` et `mail.amazon.co.uk` → `amazon.co.uk` ;
  - `{expediteur}` : nom affiché, sinon l'adresse ;
  - `{annee}` et `{mois}` sur deux chiffres, à partir de la date de l'email (UTC).
- **Segments** (choix validé) : l'Action renvoie le chemin sous forme de **liste de segments**. Chaque segment est nettoyé : `/` et `\` deviennent ` - `, les caractères de contrôle, `*` et `%` sont retirés, ainsi que les points ou espaces aux extrémités. **Le séparateur propre à la Boîte (par exemple `.` → `edf_fr`) reste à appliquer au moment du déplacement**, dans le ticket « Actions réelles ».
- **Validation** : variable inconnue ou gabarit vide refusés, dans le gabarit d'une Catégorie, le gabarit par défaut ou le dossier de repli, avec la liste des variables possibles.
- **`classify`** : affiche maintenant « Action : déplacer vers … » ou « rester en place (raison) », sans Dossier racine puisque la commande ne connaît pas de Boîte.
- **Vérifications** : 165 `bun test`, 3 Playwright, Biome, `tsc` et Docker OK.
