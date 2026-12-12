# 01: Plus jamais d'écran blanc

**What to build:** Quoi qu'il arrive (erreur d'affichage, serveur lent, coupé ou redémarré), l'utilisateur voit un écran compréhensible avec une action pour repartir, et aucun bouton ne reste bloqué.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] Une erreur d'affichage d'un écran n'efface que cet écran : message clair, « Réessayer », la navigation reste utilisable
- [x] Toute requête qui échoue (réseau, réponse illisible, délai dépassé) donne une erreur lisible et libère l'état « en cours »
- [x] Serveur injoignable : bandeau « Connexion perdue, nouvelle tentative… » puis reprise automatique quand il revient
- [x] App installée : la coquille détecte un serveur arrêté, le relance et recharge la fenêtre
- [x] Tests : erreur de rendu simulée, serveur coupé puis relancé (e2e)

## Comments

**Réalisation (12/12/2026)**
- `api()` ne lève plus jamais d'exception : panne réseau → `status: 0` et `data.error` en français ; corps illisible → erreur « Réponse inattendue du serveur (code …) ». Les boutons « en cours » sont donc toujours libérés. `listOf()` protège les listes (une erreur renvoie un objet, jamais un tableau) ; appliqué à tous les chargements de listes.
- `ErrorBoundary` à deux niveaux : autour de l'écran courant (réinitialisé quand on navigue ou quand le serveur revient : la navigation reste utilisable) et à la racine (plein écran, « Recharger la fenêtre »).
- `connection` : la première requête sans réponse affiche le bandeau « Connexion au serveur perdue… » ; on sonde `/api/health` toutes les 2 s ; au retour, le bandeau disparaît et l'écran courant recharge ses données. L'état de connexion au démarrage n'est plus confondu avec « non connecté » (plus de faux écran de connexion).
- Coquille de bureau : un arrêt du serveur non demandé déclenche une relance (attente 1, 2, 4… s, au plus 5 relances en 5 minutes, sinon notification système), même port et même jeton, puis la fenêtre rouvre sa session.
- Tests : `apps/web/test/api.test.ts` (panne réseau, réponse non JSON, liste) ; e2e `resilience.pw.ts` (écran en erreur isolé puis « Réessayer », coupure puis reprise automatique).
- La cause de fond du gel pendant un traitement en masse (traitements synchrones qui occupent le serveur) est traitée au ticket 04.
