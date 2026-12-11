# 17: Coûts et budgets

**What to build:** L'administrateur connaît le coût de son tri et peut le plafonner. Référence : PRD §3.3, §3.5.

**Blocked by:** 15 « Erreurs et surcharge »

**Status:** done

- [x] Coût par appel : `usage.cost` pour OpenRouter, sinon tokens × table de prix modifiable
- [x] Cumuls par jour, Boîte, Profil et Fournisseur ; coût du mois sur le tableau de bord
- [x] Budget mensuel optionnel par Fournisseur : alerte à 80 %, suspension des Passages à 100 % jusqu'au mois suivant ou à une hausse du budget
- [x] Tests du calcul et du déclenchement du budget

## Comments

- Chaque appel de décision réussi est enregistré dans `model_calls` (Fournisseur, modèle, Boîte, Profil, jetons, coût). L'enregistrement se fait dans le client fourni par `ProviderService`, comme le limiteur de débit : aucun appel n'y échappe. Les essais de Profil sont comptés « Hors Boîte », car ils coûtent aussi.
- Coût : `usage.cost` s'il est annoncé (OpenRouter), sinon jetons × prix de la table `model_prices` (en $ par million de jetons, modifiable par Fournisseur et par modèle). Sans prix, le coût reste **inconnu** (null) et l'appel est compté « sans prix » au tableau de bord : on n'affiche jamais 0 $ à tort. Un prix modifié s'applique aux appels suivants, sans recalculer le passé.
- Monnaie : le dollar, celle des Fournisseurs (OpenRouter facture en $). Aucune conversion.
- Les tests de connexion et de sortie structurée (1 jeton) ne sont pas comptés.
- Budget mensuel optionnel par Fournisseur, mois calculé dans le fuseau réglé. À 80 % : alerte sur le tableau de bord et dans la carte du Fournisseur. À 100 % : Passages et lots de Rattrapage refusés (409) pour les Boîtes dont le Profil utilise ce Fournisseur (modèle principal ou de repli). Le planificateur saute le créneau et le trace (`skipped` avec la raison). La suspension se lève d'elle-même au 1er du mois ou dès que le budget est relevé.
- Cumuls `/api/costs` par jour (UTC), Boîte, Profil et Fournisseur, sur le mois en cours par défaut. Les appels sont gardés 400 jours (purge avec la maintenance).
- Tests : `cost.test.ts` (core : calcul, seuils, début de mois en Europe/Paris), usage remonté par les deux SDK, `costs.test.ts` (GreenMail : cumuls, table de prix, alerte, suspension, créneau sauté, reprise par hausse du budget et au mois suivant), parcours Playwright `couts.pw.ts`.
