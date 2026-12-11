# Comportement de l'app installée en arrière-plan

Type: grilling
Status: resolved
Blocked by: —

## Question

La Planification ne tourne que si l'app installée tourne. À trancher : lancement à l'ouverture de session activé par défaut ou proposé ; fermer la fenêtre réduit-il dans la barre de menus ou quitte-t-il l'app ; ce que montre l'icône (dernier tri, erreurs, pause globale) ; comportement en veille et au réveil (rattrapage des créneaux manqués par la table de tâches, ou on saute) ; notifications système (erreur IMAP, Fournisseur en échec) ; port local fixe ou dynamique, et protection contre l'accès des autres processus locaux. Contexte : [Choix de la stack et de l'architecture](07-choix-de-la-stack.md).

## Answer

Décidé avec l'utilisateur le 2026-12-11.

- **Lancement à l'ouverture de session** : désactivé par défaut. **Proposé quand on active la première Boîte** (« lancer au démarrage pour que le tri tourne »), puis modifiable dans les réglages.
- **Fermer la fenêtre** ne quitte pas l'app : elle **reste dans la barre de menus** (macOS) ou la zone de notification (Windows, Linux). Un message l'explique la première fois. Pour quitter, on passe par le menu de l'icône.
- **Menu de l'icône** :
  - état et dernier Passage (« dernier tri il y a 4 min · 12 emails rangés ») ; l'icône passe en alerte si une Boîte est en pause ou si des emails sont en échec ;
  - **Pause globale** : suspend tous les Passages pour 1 h, jusqu'à demain ou indéfiniment ;
  - **Trier maintenant** : un Passage immédiat sur toutes les Boîtes ;
  - Ouvrir, Quitter.
- **Après une veille, un arrêt ou un redémarrage** (app installée **et Docker**, puisque la règle vit dans le binaire commun) : chaque Boîte dont un créneau a été manqué fait **un seul Passage de reprise** immédiat, dans la limite du plafond par Passage, puis reprend son rythme. Les créneaux manqués ne sont pas rejoués un par un.
- **Notifications système** :
  - **problèmes** : Boîte en pause, Fournisseur en échec répété, emails abandonnés après 3 essais. Au plus une notification par heure et par problème ;
  - **résumé quotidien** à 18 h (heure réglable), envoyé seulement s'il y a eu de l'activité : emails rangés par Catégorie et par Boîte, emails laissés en place, coût du jour.
- **Serveur local** : il écoute sur `127.0.0.1`, sur un **port libre choisi par Tauri au lancement** et transmis par `--port`. Tauri génère aussi un **jeton de session aléatoire** à chaque lancement et le transmet au binaire et à la webview. Toute requête sans ce jeton est refusée. L'utilisateur n'a aucun login à saisir dans l'app installée.
