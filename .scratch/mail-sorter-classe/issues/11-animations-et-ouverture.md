# 11 : Animations à la Apple et loader d'ouverture à halo mobile

**What to build:** des mouvements doux et physiques (courbes « ressort », fondus et légers glissements, retour
visuel à l'appui des boutons, changement d'écran fluide) et un écran d'ouverture où un halo bleu se déplace autour
du logo pendant le démarrage, dans l'app de bureau comme dans la version web. Tout s'arrête si le système demande
de réduire les animations.

**Blocked by:** 10 : Identité « bleu IA »

**Status:** done

- [x] Courbes et durées communes (jetons CSS), appliquées aux écrans, panneaux, menus, boutons, listes
- [x] Écran d'ouverture : logo + halo qui tourne autour, puis fondu vers l'app (bureau et web)
- [x] Le loader des écrans reprend le halo mobile
- [x] « Réduire les animations » respecté partout

## Comments
- Jetons de mouvement dans `styles.css` (`--ease`, `--ease-out`, `--ease-in-out`, `--dur-*`) ; entrée échelonnée des blocs de l'écran (40 ms d'écart, 160 ms au plus) ; palette, toasts, détails, coquille en fondu.
- `HaloLoader` (attente d'écran) et `Splash` (ouverture web) dans `loading.tsx` ; écran d'ouverture du bureau refait dans `apps/desktop/ui/index.html` avec le même effet.
- Animations d'entrée en `backwards` pour ne pas casser les éléments en position fixe après la fin.
- Captures : `.scratch/mail-sorter-classe/captures-11/` (dont `splash-*.png`).
