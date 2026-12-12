# 01: Plus jamais d'écran blanc

**What to build:** Quoi qu'il arrive (erreur d'affichage, serveur lent, coupé ou redémarré), l'utilisateur voit un écran compréhensible avec une action pour repartir, et aucun bouton ne reste bloqué.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Une erreur d'affichage d'un écran n'efface que cet écran : message clair, « Réessayer », la navigation reste utilisable
- [ ] Toute requête qui échoue (réseau, réponse illisible, délai dépassé) donne une erreur lisible et libère l'état « en cours »
- [ ] Serveur injoignable : bandeau « Connexion perdue, nouvelle tentative… » puis reprise automatique quand il revient
- [ ] App installée : la coquille détecte un serveur arrêté, le relance et recharge la fenêtre
- [ ] Tests : erreur de rendu simulée, serveur coupé puis relancé (e2e)
