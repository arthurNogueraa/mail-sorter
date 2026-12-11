# 10: Éditeur de Profils

**What to build:** Depuis l'UI, l'administrateur construit et règle ses Profils de décision et voit exactement ce qui sera envoyé au modèle. Référence : PRD §3.2.

**Blocked by:** 06 « UI de base et accès Docker », 09 « Stratégie de rangement : calculer l'Action »

**Status:** done

- [x] Arbre de Catégories éditable par glisser-déposer (l'ordre = la priorité), avec nom, description, gabarit de chemin et seuil par Catégorie
- [x] Réglages d'entrée par cases à cocher, consignes libres, modèle et repli, température, masquage
- [x] Aperçu du prompt complet et de l'Action calculée sur un email d'exemple
- [x] Historique des Versions, comparaison simple et retour à une Version précédente
- [x] Association d'un Profil actif à une Boîte
- [x] Tests Playwright de l'édition et du versionnage

## Comments

2026-12-11 : implémenté en TDD sur 3 seams validés : logique de l'arbre (pure), API d'aperçu et d'essai, Playwright éditeur.
- **Logique de l'arbre** (`apps/web/src/category-tree.ts`) :
  - l'ordre de l'arbre est le parcours en profondeur, et la liste est toujours renormalisée dans cet ordre ;
  - `moveCategory` déplace une Catégorie avec son sous-arbre et refuse de la placer sous elle-même ou sous une descendante ;
  - `addCategory` crée un identifiant dérivé du nom, sans accents et unique (`pro_releves_bancaires_2`) ;
  - `removeCategory` supprime le sous-arbre ;
  - `renameCategory` re-dérive l'identifiant seulement pour une Catégorie **jamais enregistrée**, sinon il reste stable.
- **Comparaison** (`profile-diff.ts`) : phrases lisibles (modèle, repli, température, seuils, masquage, champs d'entrée, consignes, stratégie, Catégories ajoutées, supprimées, renommées ou déplacées, ordre).
- **API** :
  - `POST /api/profiles/preview` : prompt système et message, sans appel au modèle ; un contenu invalide renvoie 400 avec la liste des problèmes ;
  - `POST /api/profiles/try` : appelle le modèle, puis renvoie scores, Catégories retenues avec leur chemin, justification et Action ;
  - l'email d'exemple peut être saisi champ par champ ou fourni en `.eml` ;
  - association `mailboxes.profile_id` (migration `0006`), avec `PATCH /api/mailboxes/:id { profileId }` (null pour retirer ; Profil inconnu → 400) et le Profil dans la vue de la Boîte.
- **UI** :
  - nouvel écran Profils : liste, puis éditeur (Modèle et repli, Catégories, Ce que voit le modèle, Rangement, Essayer, Historique) ;
  - arbre dans **dnd-kit** (choix validé), avec glisser à la souris et au clavier (Espace, flèches, Espace), et par Catégorie : nom, description, seuil, rangement (hérité, gabarit propre ou rester en place) ;
  - Version courante affichée ; historique avec Comparer et Restaurer ;
  - sélecteur « Profil actif » sur les cartes Boîtes.
- **Pièges rencontrés** :
  - Playwright et dnd-kit : il faut faire défiler la page **avant** de mesurer les poignées, sinon la souris vise des coordonnées périmées et le glisser ne démarre pas ;
  - un `<select>` placé dans un `<label>` hérite du texte de ses options, d'où les `aria-label` explicites ;
  - plusieurs remplacements de texte n'ont pas porté parce que Biome avait reformaté le code entre-temps. `tsc` et le parcours Playwright (page blanche) les ont révélés.
- **Vérifications** : 181 `bun test`, 4 Playwright, Biome, `tsc` et Docker OK.
- **À noter** : la migration SQLite `ALTER TABLE … ADD profile_id REFERENCES profiles(id)` générée par Drizzle n'a pas de `ON DELETE SET NULL`. La suppression d'un Profil (non proposée pour l'instant) devra d'abord détacher les Boîtes.
