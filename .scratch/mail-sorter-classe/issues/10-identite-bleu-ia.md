# 10 : Identité « bleu IA », verre et léger halo

**What to build:** l'app abandonne le champagne pour une identité sobre et technologique : fond nuit mat, accent
bleu, boutons principaux bleus avec un léger halo, boutons secondaires en verre (flou d'arrière-plan, bord fin),
sans dégradés tape-à-l'œil ni scintillements. Le logo évolue (même idée, enveloppe et lignes rangées, avec une
touche « IA ») et toutes ses déclinaisons suivent : icône d'app, barre de menus, favicon, illustrations, charte.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] Plus aucune couleur champagne dans l'interface, les icônes ni la charte
- [x] Bouton principal bleu + halo léger ; bouton secondaire « verre » ; thème clair cohérent
- [x] Nouveau logo dessiné dans VectorCraft, icônes d'app, de barre de menus et favicon régénérés
- [x] docs/charte.md et docs/decisions.md à jour
- [x] Captures avant/après

## Comments
- Palette : nuit `#07090f`, accent `#6b97ff` (clair `#2f66f5`), bouton principal en dégradé vertical bleu très court + halo `--halo` ; verre = fond translucide flouté et bord fin (`--glass*`).
- Logo : éclat au bout de la troisième ligne ; dessiné dans VectorCraft (`design/brand/krino-brand.vectorcraft`, `krino-app-icon.svg`), icônes Tauri régénérées, barre de menus (modèle noir, couleur bleue, alerte bleue + pastille rouge), favicon.
- Anciens fichiers champagne retirés (`app-icon.svg`, `mail-sorter-brand.vectorcraft`, `vide-activite.svg`) ; ils restent dans l'historique git.
- L'écran d'ouverture de l'app de bureau est refait au ticket 11 (halo mobile), dans la nouvelle palette.
- Captures : `.scratch/mail-sorter-classe/captures-10/`.
