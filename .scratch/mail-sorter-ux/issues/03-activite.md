# 03: Écran Activité

**What to build:** L'accueil devient la liste des emails triés (vraies décisions) : filtres Tout, À vérifier, Rangés, Laissés en vue ; panneau « Pourquoi » avec la justification et les scores par Catégorie ; navigation j/k ; Annulation en un geste. Il remplace le Tableau de bord et le Journal.

**Blocked by:** 02 « Coquille, navigation et palette de commandes »

**Status:** done

- [x] Liste dense alimentée par les décisions, avec dossier d'arrivée, confiance et heure
- [x] « À vérifier » défini et filtrable
- [x] Panneau « Pourquoi » : justification, scores, Version du Profil (coût par décision : non disponible, voir commentaires)
- [x] Clavier : j/k ou ↑↓, / pour chercher ; annulation avec confirmation et notification (Entrée pour valider : ticket 04)
- [x] Recherche et filtres du Journal conservés (recherche, Boîte, vues ; filtres avancés : voir commentaires)

## Comments

- **À vérifier** = laissé en place faute de certitude (Action « rester », raison `uncertain`, score sous le seuil), en réel ou en simulation. **Rangés** = déplacé ou déplaçable (simulation). **Laissés en vue** = Catégorie qui reste en place (ex. Important). **En échec** = statut `failed`. Côté serveur : paramètre `view=review|sorted|kept` de `/api/decisions`, testé.
- Le détail d'une décision renvoie `categoryPaths` (chemins lisibles des Catégories de la Version utilisée) : les scores s'affichent « Pro > Factures » et non `pro_factures`.
- L'Activité remplace le Tableau de bord et le Journal (`#/journal` y mène aussi). Rien n'est perdu : le résumé du jour et le coût du mois sont en tête ; chaque Boîte devient une pastille (mode, Profil, alertes) ; le détail des coûts par Fournisseur, Boîte et Profil passe dans Fournisseurs, à côté des prix et budgets.
- Filtres avancés de l'ancien Journal (Catégorie par identifiant, premier dossier, période) : retirés de l'interface, l'API les garde. Les vues et la recherche couvrent l'usage courant ; les remettre si le besoin revient.
- Coût par décision : `model_calls` n'est pas rattaché aux décisions. Le panneau montre modèle et durée ; un lien décision ↔ appel serait une migration à part, sans urgence.
- « Entrée pour valider » une suggestion à vérifier relève de « Ranger ailleurs » (ticket 04), qui sait déplacer l'email.
- Le prompt envoyé et l'ajout au Banc d'essai sont repliés (`<details>`) pour garder le panneau lisible ; après une annulation, la correction est proposée d'emblée.
- Notification réutilisable (`toast.tsx`) avec action facultative, prête pour « Annuler » au ticket 04.
