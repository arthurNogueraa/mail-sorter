# 01: Fondations visuelles

**What to build:** Toute l'app adopte le langage visuel Console (couleurs, typographie, densité, composants) en thème sombre et clair selon le système, et les défauts relevés par l'audit disparaissent, sans encore changer la structure des écrans.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] Jetons de couleur, typographie et espacements Console, thème sombre et clair suivant le système
- [x] Composants de base cohérents : bouton principal, secondaire et discret ; touche clavier ; étiquette ; sélecteur de fichiers en français (notification avec « Annuler » et étiquette de dossier : ticket 03, où elles servent)
- [x] Plus de vides verticaux, plus de mots coupés, plus de « (s) », liens d'un seul style
- [x] Les parcours Playwright existants passent (ceux qui n'ont pas besoin de GreenMail ; les autres attendent Docker)

## Comments

- Feuille de style réécrite autour de jetons (`--bg`, `--panel`, `--raise`, `--line`, `--ink`, `--muted`, `--accent`…), redéfinis pour le thème sombre sous `prefers-color-scheme`. Les noms de classes existants sont conservés : la structure des écrans change dans les tickets suivants.
- Vides verticaux : `.content` est une grille, il lui manquait `align-content: start`. Mots coupés : `word-break: break-all` remplacé par `overflow-wrap: anywhere`. Les boutons ne s'étirent plus dans les grilles.
- Pluriels : `count(n, singulier, pluriel)` dans `core` (0 et 1 au singulier, milliers à la française), utilisé côté interface et dans les messages du serveur (alertes, résumé quotidien, CLI).
- `FilePicker` : le bouton natif suit la langue du navigateur ; le champ réel reste dans la page, invisible, et porte le libellé (lecteurs d'écran, tests).
- Notification avec « Annuler » et étiquette de dossier colorée : reportées au ticket 03, le premier écran qui s'en sert.
