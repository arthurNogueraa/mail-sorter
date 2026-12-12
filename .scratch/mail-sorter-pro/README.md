# Grade professionnel

Demande du 12/12/2026 après essai de la v0.2.0 : « on ne veut pas un MVP, on veut une application avec un grade
professionnel ». Constats de l'utilisateur : pas de tri automatique sans validation (doit être une option), écran
blanc et app inaccessible pendant un traitement en masse, aucun loader, pas d'identité visuelle propre.

Choix de l'utilisateur :
- **3 modes de tri par Boîte** : Simulation (rien ne bouge) / Avec validation (les déplacements attendent l'accord
  dans Activité) / Automatique (les déplacements se font sans validation, à heures fixes).
- En Automatique, un email incertain (sous le seuil) **reste en place** et apparaît dans « À vérifier ».
- Identité **« Premium sombre »** : sombre par défaut, dégradés subtils, rendu produit haut de gamme ; logo, icône,
  loaders animés, créés avec VectorCraft.
- **Serveur MCP** (Claude ou un autre LLM crée des Profils) : dans ce lot, en dernier.

Diagnostic de départ (12/12/2026) : aucun ErrorBoundary (une erreur de rendu efface tout l'écran) ; `api()` sans
gestion d'erreur (un bouton reste bloqué) ; « Trier maintenant », l'Aperçu et les imports du Banc d'essai sont
synchrones et occupent la boucle du serveur ; la coquille de bureau ne surveille pas le serveur ; aucun loader,
logo ni favicon.

Les tickets se traitent dans l'ordre de leurs blocages.
