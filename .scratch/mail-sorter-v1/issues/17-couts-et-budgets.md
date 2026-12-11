# 17: Coûts et budgets

**What to build:** L'administrateur connaît le coût de son tri et peut le plafonner. Référence : PRD §3.3, §3.5.

**Blocked by:** 15 « Erreurs et surcharge »

**Status:** ready-for-agent

- [ ] Coût par appel : `usage.cost` pour OpenRouter, sinon tokens × table de prix modifiable
- [ ] Cumuls par jour, Boîte, Profil et Fournisseur ; coût du mois sur le tableau de bord
- [ ] Budget mensuel optionnel par Fournisseur : alerte à 80 %, suspension des Passages à 100 % jusqu'au mois suivant ou à une hausse du budget
- [ ] Tests du calcul et du déclenchement du budget
