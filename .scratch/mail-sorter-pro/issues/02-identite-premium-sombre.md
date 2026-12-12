# 02: Identité « Premium sombre »

**What to build:** mail-sorter a une identité propre et reconnaissable : un signe et un logo, l'icône de l'app sur tous les systèmes, le favicon, une palette sombre par défaut aux dégradés subtils et une typographie choisie, documentés dans une charte.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] Signe et logotype dessinés dans VectorCraft, sources versionnées (.vectorcraft + SVG)
- [x] Icônes de l'app régénérées pour macOS, Windows, Linux, plus icônes de barre de menus (normale et alerte)
- [x] Favicon et logo dans l'interface (barre latérale, connexion, assistant)
- [x] Jetons de couleur et de typographie revus : sombre par défaut, clair conservé et cohérent ; contrastes AA vérifiés
- [x] Charte courte (docs) : signe, couleurs, typo, usages

## Comments

**Réalisation (12/12/2026)**
- Signe dessiné dans VectorCraft après un premier essai écarté (enveloppe classique, trop banale) : le rabat d'une enveloppe au-dessus de trois lignes rangées. Source : `design/brand/mail-sorter-brand.vectorcraft`. Exports : SVG et PNG 1024 de l'icône, icônes de la barre de menus en 64 px, favicon.
- Icônes de l'app régénérées avec `cargo tauri icon`. Barre de menus : icône « modèle » sur macOS (adaptée au thème), signe en champagne ailleurs, pastille rouge en alerte.
- Jetons de couleur « Premium sombre » : fond nuit avec halos discrets, panneaux en léger dégradé, accent champagne. Sombre par défaut ; thème clair (papier chaud) ou celui du système au choix dans Réglages > Général > Apparence, mémorisé sur l'appareil.
- Logo dans la barre du haut, tuile d'app sur la création du compte et la connexion. Bouton principal en dégradé avec relief, barre du haut translucide.
- Typographie : police du système, rien n'est téléchargé (l'app reste utilisable hors ligne).
- Charte : `docs/charte.md`. Script de captures pour la revue visuelle : `CAPTURES=<dossier> bunx playwright test e2e/captures.pw.ts`.
