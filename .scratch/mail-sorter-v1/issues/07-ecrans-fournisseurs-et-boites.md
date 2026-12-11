# 07: Écrans Fournisseurs et Boîtes

**What to build:** Depuis l'UI, l'administrateur crée, teste et modifie ses Fournisseurs et ses Boîtes, sans jamais revoir un secret enregistré. Référence : PRD §3.1, §3.3.

**Blocked by:** 04 « Fournisseurs LLM », 05 « Boîtes IMAP », 06 « UI de base et accès Docker »

**Status:** done

- [x] Liste, création, édition, suppression des Fournisseurs avec bouton « Tester » et choix du modèle
- [x] Liste, création, édition des Boîtes avec test de connexion, choix des Dossiers surveillés dans l'arborescence et du Dossier racine
- [x] Les champs secrets sont en écriture seule (remplacer, jamais afficher)
- [x] Épinglage d'un certificat auto-signé avec affichage de l'empreinte
- [x] Tests Playwright des deux écrans

## Comments

2026-12-11 : implémenté en TDD sur 3 seams validés : Playwright écran Fournisseurs, Playwright écran Boîtes, arborescence des dossiers (logique pure).
- **Navigation** : barre latérale (Tableau de bord, Boîtes, Fournisseurs, Sécurité), avec l'écran courant dans l'ancre d'URL (`#/boites`) et sans bibliothèque de routage. C'est l'option recommandée, retenue faute de réponse sur ce point. Recharger la page garde l'écran.
- **Écran Fournisseurs** :
  - liste en cartes, ajout, modification (la nouvelle clé est facultative : vide, on garde l'actuelle) et suppression confirmée dans la page, sans `confirm()` du navigateur ;
  - liste des seuls modèles de décision ou « à tester », avec un bouton Tester par modèle (latence ou erreur) et un bouton Valider pour les modèles « à tester » ;
  - clé affichée seulement sous forme masquée.
- **Écran Boîtes** :
  - formulaire (nom, serveur, port, TLS ou STARTTLS, identifiant, mot de passe) et « Tester la connexion » ;
  - un certificat non reconnu s'affiche avec son empreinte SHA-256, et « Faire confiance à ce certificat » l'épingle puis relance le test ;
  - Dossiers surveillés choisis dans l'arborescence, en cases à cocher (INBOX par défaut) ; Dossier racine choisi parmi les dossiers ;
  - cartes avec état, test et suppression ; nouveau mot de passe facultatif en modification.
- **Arborescence** : `buildFolderTree` gère le séparateur IMAP (`/` ou `.`), recrée les parents absents et trie à la française. L'API renvoie maintenant le `delimiter` de chaque dossier (test ajouté).
- **Accessibilité** : listes imbriquées dans un `fieldset` « Dossiers », plutôt qu'un rôle ARIA `tree` incomplet sans navigation clavier (signalé par Biome).
- **Tests** :
  - 108 `bun test` ;
  - 3 parcours Playwright (premier lancement, Fournisseurs contre un faux serveur LLM `node:http`, Boîtes contre GreenMail ; ce dernier est sauté sans Docker) ;
  - Biome, `tsc` et Docker OK.
- Les deux nouveaux parcours ont bien échoué avant l'écriture des écrans.
