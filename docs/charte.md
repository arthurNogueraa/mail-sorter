# Charte visuelle de Krino : « bleu IA »

Krino vient du grec *krinō* : trier, discerner. Le ton visuel est classe et technologique, sans effet
tape-à-l'œil : fond nuit mat, un seul accent bleu, du verre pour les commandes secondaires, et des mouvements
doux.

Sources : `design/brand/krino-brand.vectorcraft` (VectorCraft) et `krino-app-icon.svg`, exports dans
`design/brand/`.

## Le signe

Le rabat d'une enveloppe posé sur trois lignes rangées, de la plus longue à la plus courte : un email qui arrive,
puis l'ordre. Au bout de la dernière ligne, un éclat à quatre branches marque le tri fait par l'IA. Les traits
sont arrondis et d'épaisseur constante, avec un dégradé bleu clair → bleu (`#b9d3ff → #4c7dff`). Les deuxième et
troisième lignes sont à 62 % et 34 % d'opacité. L'éclat est plein, presque blanc (`#e3edff`), avec un halo bleu
seulement sur l'icône de l'app.

- **Icône de l'app** : le signe sur une tuile nuit (`#151c30 → #05070d`), éclairée par un halo bleu venant du
  haut (`krino-app-icon.svg`, `app-icon-1024.png`). Les icônes macOS, Windows et Linux en sont générées avec
  `cargo tauri icon design/brand/app-icon-1024.png -o apps/desktop/src-tauri/icons`.
- **Barre de menus** : sur macOS, le signe noir en icône « modèle », que le système adapte au thème
  (`tray.png`). Ailleurs, le signe en bleu (`tray-color.png`). En alerte, le signe en bleu avec une pastille rouge
  (`tray-alert.png`).
- **Interface** : `BrandMark`, `Logo` (signe et nom) et `BrandTile` dans `apps/web/src/brand.tsx`. La géométrie
  (`MARK`) est partagée avec les loaders animés.
- **Favicon** : la tuile et le signe, simplifiés pour les petites tailles (`favicon.svg`, intégré dans
  `index.html`).

Ne pas déformer le signe, ne pas changer ses couleurs en dehors des jetons, et laisser autour une marge d'au
moins une épaisseur de trait.

## Le nom

« Krino », avec une majuscule, en graisse demi-grasse et approche serrée (−0,02 em). Les identifiants techniques
restent `mail-sorter` : commande, dossier de données, trousseau, identifiant macOS, dépôt et image Docker.

## Couleurs (jetons CSS, `apps/web/src/styles.css`)

| Rôle | Sombre (défaut) | Clair |
|---|---|---|
| Fond | `#07090f` + un halo bleu très léger en haut | `#f4f6fa` |
| Panneau | `#0d111a` | `#ffffff` |
| Relief / ligne | `#141a26` / `#1b2232` | `#eef1f7` / `#e2e7ef` |
| Texte / secondaire | `#e9edf5` / `#8b94a7` | `#0e1526` / `#5c667a` |
| Accent | `#6b97ff` ; bouton `#5f8eff → #3a69f0` | `#2f66f5` ; bouton `#4a7dff → #2a5ee8` |
| Verre (bouton secondaire) | blanc à 5,5 %, bord blanc à 11 %, flou 12 px | blanc à 65 %, bord encre à 10 % |
| Succès / attention / erreur | `#3fcf8e` / `#f5b74f` / `#ff6a61` | `#1a8a55` / `#a8690f` / `#d93a30` |

Les paires texte/fond respectent le niveau WCAG AA. Le texte secondaire reste au-dessus de 4,5:1. L'accent est
assombri en thème clair pour rester lisible sur blanc.

## Typographie

Police du système (Inter si installée, sinon San Francisco, Segoe UI…) : aucune police n'est téléchargée, l'app
fonctionne hors ligne. Les titres sont serrés (−0,015 em), les chiffres à chasse fixe (`tnum`).

## Contrôles

- Champs, listes déroulantes et boutons : **36 px** de haut, retrait 12 px, rayon 8 px ; version compacte
  (`.small`, rangées de liste, segments) : **28 px**. Une ligne ne mélange jamais deux hauteurs.
- Libellé au-dessus du champ, 13 px en texte secondaire, 6 px d'écart ; aide en dessous, 13 px discrète.
- Formulaires en ligne : champs et bouton alignés sur le bas des contrôles.
- Navigation : rangées de 32 px, sous-rangées de 28 px.
- Texte : titre de page 24, titre de carte 16, corps 14, intertitres et libellés 13, méta 12. Trois rôles :
  principal, secondaire, discret.
- États : pastille de couleur + texte, sur surface neutre. Montants au format français (`1,20 $`).

## Usages

- **Un seul bouton principal par zone** : bleu, reflet fin en haut et léger halo bleu, un peu plus présent au
  survol. Les autres boutons sont en verre.
- **Pas de bling** : pas de dégradés multicolores, de texte en dégradé, de scintillements ni de halos larges.
  Le halo est réservé au bouton principal, au loader et à l'écran d'ouverture.
- **Thème** : sombre par défaut ; clair ou celui du système au choix (Réglages > Général > Apparence),
  mémorisé sur l'appareil.
- **Mouvement** : voir le ticket 11 (courbes et durées communes) ; tout s'arrête quand le système demande de
  réduire les animations.
