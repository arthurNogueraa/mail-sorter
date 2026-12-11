# Premier lancement et accès à l'UI

Type: grilling
Status: resolved
Blocked by: —

## Question

Que voit l'administrateur au premier démarrage, et comment l'UI est-elle protégée ? À trancher : étapes de l'assistant de premier lancement (compte admin, premier Fournisseur, première Boîte en Mode simulation, premier Profil à partir d'un modèle ?) ; authentification de l'UI **en Docker** (login par mot de passe admin, durée des sessions, 2FA ?). L'app installée est déjà tranchée : pas de login, `127.0.0.1`, port libre et jeton de session (voir [Comportement de l'app installée en arrière-plan](15-app-installee-arriere-plan.md)) ; l'assistant est-il le même dans les deux formes ; récupération si l'admin oublie son mot de passe sans variable d'environnement (procédure en ligne de commande dans le conteneur ?) ; HTTPS laissé à un reverse proxy ou intégré. Contexte : [Stockage des secrets et identifiants](08-secrets-et-identifiants.md), [Choix de la stack et de l'architecture](07-choix-de-la-stack.md).

## Answer

Décidé avec l'utilisateur le 2026-12-11.

- **Assistant de premier lancement**, identique dans les deux formes sauf la première étape. Chaque étape peut être sautée :
  1. **compte admin**, en Docker seulement ;
  2. **premier Fournisseur**, avec un appel de test ;
  3. **première Boîte**, avec un test IMAP, activée en **Mode simulation** ;
  4. **premier Profil** à partir d'un modèle : **Personnel**, **Professionnel**, **Indépendant / mixte** ou **Vide**.
- **Protection du premier démarrage en Docker** : au premier lancement, le binaire écrit un **code de configuration à usage unique** dans les logs du conteneur. L'assistant l'exige pour créer le compte admin.
- **Authentification en Docker** :
  - **mot de passe admin** haché en Argon2id ;
  - **session par cookie** `HttpOnly` / `SameSite`, valable **30 jours glissants** ;
  - **limitation des tentatives** ;
  - **2FA TOTP optionnelle**, activable dans les réglages.
- **Mot de passe oublié** : `docker exec <conteneur> mail-sorter reset-admin --data-dir /data` affiche un nouveau code de configuration et réinitialise mot de passe et 2FA. Boîtes, Profils et secrets restent intacts. Il n'y a pas de variable d'environnement.
- **HTTPS** : il est laissé à un **reverse proxy**. Le dépôt fournit des exemple `docker compose` avec Caddy (certificat automatique) ; Traefik documenté (voir [Mises à jour, migrations et déploiement](18-mises-a-jour-et-deploiement.md)). Le cookie passe en `Secure` dès que la requête arrive en HTTPS (via `X-Forwarded-Proto` d'un proxy déclaré de confiance dans les réglages). L'UI affiche un avertissement en cas d'accès HTTP hors `localhost`.
- **App installée** : pas de login (voir [Comportement de l'app installée en arrière-plan](15-app-installee-arriere-plan.md)).
