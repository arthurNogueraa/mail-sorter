# 04: Ranger ailleurs (Correction)

**What to build:** Depuis l'Activité, l'utilisateur range un email dans une autre Catégorie en un geste (touches 1–9, palette ou clic) : l'email est déplacé dans la Boîte et la correction devient un exemple qui améliore les prochains tris.

**Blocked by:** 03 « Écran Activité »

**Status:** done

- [x] L'email est déplacé vers le dossier de la Catégorie choisie, ou laissé en place
- [x] La correction est enregistrée comme exemple du Profil, de façon visible et réversible
- [x] Annuler restaure l'emplacement et l'exemple

## Comments

- API : `POST /api/decisions/:id/correct { categoryId }` (`null` = laisser dans la boîte de réception) et `POST /api/decisions/:id/correct/undo`, sérialisés par la file de la Boîte comme l'Annulation. `CorrectionService` à part du `PassageService` (dont il réutilise la connexion IMAP et l'exécuteur d'Action).
- Le dossier est calculé par la **Stratégie de rangement de la Version courante** (même Gabarit, même Dossier racine qu'un tri normal) : corriger revient à « ce que le tri aurait dû faire ». Une Catégorie qui reste en place (Important) ramène l'email dans son dossier d'origine.
- Avant de déplacer, l'email est relu à son emplacement actuel et sa clé vérifiée : s'il a été déplacé entre-temps, refus (409) plutôt qu'un déplacement à l'aveugle.
- En Mode simulation, rien ne bouge dans la Boîte : la correction ne change que la décision et l'exemple.
- La décision garde `corrected_at` et l'état d'avant la **première** correction (`correction_previous`, migration 0017) : l'Annulation rétablit l'état d'origine, même après plusieurs corrections successives.
- Exemple épinglé : nouveau champ `decisionId` ; une seule correction par email ; au plus **20** exemples issus de corrections par Profil (les plus anciens cèdent la place) pour borner la taille du prompt et son coût. Chaque correction crée une Version du Profil, comme l'épinglage du Banc d'essai : l'historique reste exact.
- Interface : section « Pas au bon endroit ? » (« Où le ranger ? » pour un email à vérifier) avec une touche par Catégorie ; la suggestion (meilleur score) est mise en avant. Clavier : 1–9, 0 (laisser dans la boîte), Entrée (accepter la suggestion d'un email à vérifier ; sur un bouton, Entrée garde son rôle). Palette ⌘K : « Ranger dans … » pour l'email choisi (les écrans publient leurs commandes via `ScreenCommands`). Notification « Rangé dans … » avec « Annuler ».
- Glossaire : termes **Correction** et **À vérifier** ajoutés à `CONTEXT.md`.
