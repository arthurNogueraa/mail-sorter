# Charte visuelle : « Premium sombre »

Sources : `design/brand/mail-sorter-brand.vectorcraft` (VectorCraft), exports dans `design/brand/`.

## Le signe

Le rabat d'une enveloppe posé sur trois lignes rangées, de la plus longue à la plus courte : un email qui arrive,
puis l'ordre. Traits arrondis d'épaisseur constante, dégradé champagne de gauche à droite. Les deuxième et troisième
lignes sont à 60 % et 30 % d'opacité.

- **Icône de l'app** : le signe sur une tuile « nuit » aux coins arrondis (`app-icon.svg`, `app-icon-1024.png`).
  Les icônes macOS, Windows et Linux en sont générées avec `cargo tauri icon design/brand/app-icon-1024.png -o apps/desktop/src-tauri/icons`.
- **Barre de menus** : sur macOS, un signe noir en icône « modèle », que le système adapte au thème (`tray.png`). Ailleurs, le signe en champagne (`tray-color.png`). En alerte, le signe en champagne avec une pastille rouge (`tray-alert.png`).
- **Interface** : `BrandMark`, `Logo` (signe et nom) et `BrandTile` dans `apps/web/src/brand.tsx`. La géométrie (`MARK`) est partagée avec les loaders animés.
- **Favicon** : la tuile et le signe, simplifiés pour les petites tailles (`favicon.svg`, intégré dans `index.html`).

Ne pas déformer le signe, ne pas changer ses couleurs en dehors des jetons, et laisser autour une marge d'au moins une épaisseur de trait.

## Couleurs (jetons CSS, `apps/web/src/styles.css`)

| Rôle | Sombre (défaut) | Clair |
|---|---|---|
| Fond | `#0a0c12` + halos discrets (champagne en haut à gauche, bleu nuit à droite) | `#f6f4ef` (papier chaud) |
| Panneau | `#11141c` + léger dégradé vers le haut | `#ffffff` |
| Relief / ligne | `#181c27` / `#232837` | `#efece5` / `#e3ded3` |
| Texte / secondaire | `#ece9e2` / `#8c90a0` | `#17181f` / `#6a6e7c` |
| Accent (champagne) | `#e3c285`, dégradé `#f3dda8 → #c9964b` | `#8a6421`, dégradé `#a77a2c → #7a5518` |
| Succès / attention / erreur | `#4fd18b` / `#f2b652` / `#f0625f` | `#1d8a4e` / `#a8690f` / `#c9302c` |

Les paires texte/fond respectent le niveau WCAG AA. Le texte secondaire reste au-dessus de 4,5:1. L'accent est
assombri en thème clair pour rester lisible sur blanc.

## Typographie

Police du système (Inter si installée, sinon San Francisco, Segoe UI…) : aucune police n'est téléchargée, l'app
fonctionne hors ligne. Les titres sont serrés (−0,015 em), les chiffres à chasse fixe (`tnum`). Le nom s'écrit
« **mail**sorter » dans le logo, avec « sorter » en couleur secondaire.

## Usages

- Un seul bouton principal par zone : dégradé champagne avec un léger relief. Les autres boutons sont secondaires (panneau et filet).
- Thème : sombre par défaut ; clair ou celui du système au choix (Réglages > Général > Apparence), mémorisé sur l'appareil.
- Les animations restent discrètes et sont coupées quand le système demande de réduire les animations (ticket 03).
