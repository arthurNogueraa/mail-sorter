# 07: Finitions professionnelles

**What to build:** L'app a la tenue d'un produit fini : transitions sobres entre écrans, états vides illustrés dans la charte, micro-interactions (survol, validation, correction), cohérence des espacements et des textes sur tous les écrans.

**Blocked by:** 02 « Identité Premium sombre », 03 « Loaders et états de chargement »

**Status:** done

- [x] Illustrations d'états vides (Activité, Boîtes, Règles, Banc d'essai) dessinées dans VectorCraft
- [x] Transitions et micro-interactions, désactivées si « réduire les animations »
- [x] Revue écran par écran en clair et en sombre, captures avant/après

## Comments

**Réalisation (12/12/2026)**
- Illustrations des états vides : un modèle dessiné dans VectorCraft (planche « vide-activite » de `design/brand/mail-sorter-brand.vectorcraft`, export `vide-activite.svg`). Composition : halo champagne, tuile nuit, motif au trait, deux éclats. Elle est déclinée en composant (`illustrations.tsx`) avec quatre motifs : Activité (le signe, lignes vides), Boîtes (bac de réception), Règles de tri (arbre de Catégories), Banc d'essai (liste cochée). Les couleurs suivent les jetons, donc les illustrations s'adaptent au thème clair. Le Banc d'essai vide a désormais un vrai état vide qui explique à quoi sert un Jeu de données.
- Transitions et micro-interactions : entrée douce de chaque écran, éclats qui scintillent, léger enfoncement des boutons au clic, transitions des liens et des lignes. Tout est coupé quand le système demande de réduire les animations.
- Revue écran par écran (captures `captures-apres/`, sombre et clair) :
  - L'enveloppe d'écran ajoutée au ticket 01 annulait l'espacement de la zone de contenu, d'où des blocs collés. Corrigé.
  - Le bouton-lien principal (« Ajouter une Boîte » de l'Activité) passe au même dégradé que les autres boutons principaux.
- Avant : `.scratch/ux/captures-avant` et les captures du ticket 02 ; après : `captures-apres/`.
