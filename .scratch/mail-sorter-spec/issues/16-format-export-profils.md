# Format d'export et d'import des Profils de décision

Type: grilling
Status: resolved
Blocked by: —

## Question

Quel fichier produit l'export d'un Profil de décision (YAML ou JSON), et que contient-il ? À trancher : export de la version courante seule ou de l'historique des versions ; rattachement au Fournisseur à l'import (le Profil ne contient jamais de secret, il référence le Fournisseur par son nom, voir [Stockage des secrets](08-secrets-et-identifiants.md)) ; exemples épinglés (inclus avec le contenu des emails, au risque d'exposer des données, ou exclus) ; version du format et migration lors d'un import depuis une version antérieure de l'app ; conflits à l'import (Profil de même nom, Fournisseur absent). Faits de départ : [Contenu d'un Profil de décision](05-contenu-profil-de-decision.md), [Stockage des secrets et identifiants](08-secrets-et-identifiants.md).

## Answer

Décidé avec l'utilisateur le 2026-12-11.

- **Format** : **YAML**, validé par un **JSON Schema versionné et publié** dans le dépôt, ce qui donne la validation et l'autocomplétion dans les éditeurs. L'import accepte aussi le JSON.
- **Contenu** : **une seule Version** de Profil (la courante par défaut, ou n'importe quelle Version de l'historique). On y trouve le modèle et le modèle de repli, la température, les réglages d'entrée, les consignes, l'arbre des Catégories avec leurs **identifiants stables et lisibles** (ex. `pro.factures`), descriptions et Gabarits de chemin, la Stratégie de rangement, les seuils et l'option de masquage. Le Fournisseur est référencé par son **nom et son type**, **jamais avec un secret**. L'historique complet ne voyage que dans la Sauvegarde complète.
- **Exemples épinglés** : **exclus par défaut** (le fichier indique seulement leur nombre). Une case « inclure les exemples » les embarque, après un avertissement sur les données personnelles et en appliquant le masquage si le Profil l'active.
- **Écran d'import** : il affiche un résumé et fait **associer un Fournisseur local**, présélectionné s'il a le même nom ou le même type, ou en créer un. Il vérifie que le modèle existe chez ce Fournisseur.
- **Conflit de nom** : l'utilisateur choisit entre **ajouter comme nouvelle Version** du Profil existant et **importer comme nouveau Profil** (renommé « … (importé) »). Rien n'est jamais écrasé.
- **Compatibilité** : chaque fichier porte un `formatVersion`. Les formats plus anciens sont **migrés automatiquement**. Un format plus récent que l'app est refusé avec le message « mettez l'app à jour ».
- **Identifiants de Catégories conservés** à l'import : un Jeu de données déjà étiqueté reste compatible avec le Profil importé, et les Comparaisons restent possibles.
