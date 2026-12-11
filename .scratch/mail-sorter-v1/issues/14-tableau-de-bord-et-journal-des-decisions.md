# 14: Tableau de bord et journal des décisions

**What to build:** L'administrateur voit d'un coup d'œil l'état de ses Boîtes et peut parcourir, comprendre et annuler les décisions. Référence : PRD §3.5, ticket de carte « Suivi de l'activité ».

**Blocked by:** 07 « Écrans Fournisseurs et Boîtes », 13 « Actions réelles et sortie du Mode simulation »

**Status:** ready-for-agent

- [ ] Tableau de bord : une carte par Boîte (Profil actif, mode, dernier et prochain Passage, alertes), compteurs du jour, dernières décisions
- [ ] Journal filtrable par Boîte, Catégorie, Action, statut, période, expéditeur ou sujet
- [ ] Détail d'une décision : scores, justification, Version de Profil, prompt envoyé (masqué si l'option est active), durée
- [ ] Annulation : l'email revient dans son dossier d'origine s'il est encore à destination ; il est marqué « annulé » et n'est plus jamais retraité
- [ ] Rétention du journal 90 jours (réglable)
- [ ] Tests Playwright du journal et de l'Annulation
