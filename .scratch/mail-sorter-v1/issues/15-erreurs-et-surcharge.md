# 15: Erreurs et surcharge

**What to build:** Le tri résiste aux pannes : un email en échec est réessayé puis abandonné, une Boîte aux identifiants refusés se met en pause, et une surcharge déclenche une attente croissante plutôt qu'un blocage du compte. Référence : PRD §3.1, tickets de carte « Cycle de traitement d'une Boîte » et « Limites de débit IMAP ».

**Blocked by:** 13 « Actions réelles et sortie du Mode simulation »

**Status:** ready-for-agent

- [ ] Échec LLM (après repli) : email laissé en place, réessayé aux 3 Passages suivants, puis abandonné et listé
- [ ] Identifiants refusés : Boîte en pause jusqu'à correction ; erreur réseau : réessai au Passage suivant
- [ ] Surcharge IMAP ou HTTP 429/5xx : attente exponentielle (30 s → 15 min) respectant `Retry-After` ; pause et alerte après 5 échecs ; ces erreurs ne consomment pas les 3 essais d'un email
- [ ] Limites de débit par Fournisseur (requêtes/minute, appels simultanés ; 60/min et 4 par défaut, 1 pour un modèle local), partagées par toutes les tâches
- [ ] Écrans « emails en échec » (relance manuelle) et « Boîtes en pause »
- [ ] Tests des transitions d'état
