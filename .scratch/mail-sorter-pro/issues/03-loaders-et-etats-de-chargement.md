# 03: Loaders animés et états de chargement

**What to build:** Chaque attente a un retour visuel de marque : loader animé du signe, squelettes pendant le chargement des listes, barres de progression pour les traitements longs, boutons avec indicateur. Plus aucun « Chargement… » en texte nu.

**Blocked by:** 02 « Identité Premium sombre »

**Status:** done

- [x] Loader animé dérivé du signe (SVG + CSS), en tailles bouton / panneau / plein écran
- [x] Squelettes pour les listes (Activité, Boîtes, Règles de tri, Banc d'essai)
- [x] Bouton « en cours » commun (loader + libellé, désactivé)
- [x] Respect de « réduire les animations » du système
- [x] Écran de démarrage de l'app installée aux couleurs de la marque

## Comments

**Réalisation (12/12/2026)**
- `Loader` : le signe de la marque s'anime. Le rabat se trace, puis les trois lignes se rangent l'une après l'autre (SVG `pathLength` et `stroke-dashoffset`, 1,8 s en boucle). Trois tailles : 15 px dans les boutons, 36 px dans les panneaux, 56 px en plein écran. La géométrie est partagée avec le logo (`MARK` dans `brand.tsx`).
- `LoadingPanel` remplace tous les « Chargement… » en texte nu (connexion au serveur, Réglages, Alertes, Banc d'essai, assistant).
- `Skeleton` : lignes fantômes chatoyantes pendant le chargement des listes (Activité, Boîtes, Règles de tri, Banc d'essai, Fournisseurs, À surveiller).
- `BusyButton` : un bouton désactivé qui montre le loader et un libellé (« Test en cours… », « Tri en cours… », « Import en cours… », « Analyse en cours… »). Les tests de Fournisseur affichent le loader dans leur message d'état.
- « Réduire les animations » : le tracé s'arrête, le signe reste affiché et respire doucement, les squelettes deviennent fixes.
- App installée : l'écran de démarrage reprend la tuile de l'app avec le signe animé, sur le fond nuit de la marque.
- Test e2e : un squelette s'affiche quand la liste tarde (`resilience.pw.ts`).
