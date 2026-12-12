# 09 : Rubrique « Amélioration » des Profils, masquable

**What to build:** une rubrique « Amélioration » dans la barre latérale regroupe ce qui sert à affiner les règles
de tri : une page « Pistes » qui montre, par Profil utilisé, où il se trompe (Corrections, emails déplacés à la
main, emails laissés « À vérifier », Propositions refusées, Catégories les plus corrigées) avec l'action conseillée
pour chacun ; le Banc d'essai ; les Connexions IA (Claude conçoit les règles). Un interrupteur dans Réglages >
Général affiche ou masque la rubrique (barre latérale et palette ⌘K). Masquée, ses pages restent joignables par
leur adresse et rien ne change au tri.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] La barre latérale montre « Amélioration » (Pistes, Banc d'essai, Connexions IA) quand l'option est active
- [x] L'option se règle dans Réglages > Général, est enregistrée côté serveur et s'applique sans recharger
- [x] La page Pistes donne, par Profil et sur 30 jours : emails triés, Corrections, déplacements à la main, « À vérifier », refus, taux d'erreur, Catégories les plus corrigées
- [x] Chaque piste propose une action concrète (voir les emails, ouvrir le Profil, tester au Banc d'essai, demander à Claude)
- [x] État vide soigné quand rien n'a encore été trié
- [x] Tests serveur (calcul des pistes, réglage) et e2e (afficher / masquer)

## Comments
- Rubrique affichée par défaut (personne ne perd le Banc d'essai) ; masquée, le Banc d'essai revient sous les Règles de tri. Réglage côté serveur `ui.showImprovement` : un choix d'organisation, le même sur tous les appareils.
- Pistes calculées à la demande depuis le journal (30 jours), sans nouvelle table. Taux d'erreur = (Corrections + Annulations) / emails décidés ; pannes exclues ; « À vérifier » compté à part (hésitation, pas erreur).
- Conseils : confusion entre deux Catégories (≥ 2 corrections identiques), ≥ 20 % « À vérifier » (seuil / descriptions), peu d'exemples, Banc d'essai dès 10 % d'erreurs.
- Outil MCP `get_improvement` (lecture seule) : Claude part des vraies erreurs pour proposer une Version.
- Connexions IA présentes dans la rubrique et toujours dans les Réglages (rien ne disparaît si la rubrique est masquée).
- Interrupteur optimiste (retour en arrière si le serveur refuse), comme celui de MCP.
- Tests : improvement.test.ts (4), mcp.test.ts étendu, e2e/amelioration.pw.ts.
