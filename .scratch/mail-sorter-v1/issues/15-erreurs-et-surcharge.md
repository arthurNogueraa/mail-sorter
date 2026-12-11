# 15: Erreurs et surcharge

**What to build:** Le tri résiste aux pannes : un email en échec est réessayé puis abandonné, une Boîte aux identifiants refusés se met en pause, et une surcharge déclenche une attente croissante plutôt qu'un blocage du compte. Référence : PRD §3.1, tickets de carte « Cycle de traitement d'une Boîte » et « Limites de débit IMAP ».

**Blocked by:** 13 « Actions réelles et sortie du Mode simulation »

**Status:** done

- [x] Échec LLM (après repli) : email laissé en place, réessayé aux 3 Passages suivants, puis abandonné et listé
- [x] Identifiants refusés : Boîte en pause jusqu'à correction ; erreur réseau : réessai au Passage suivant
- [x] Surcharge IMAP ou HTTP 429/5xx : attente exponentielle (30 s → 15 min) respectant `Retry-After` ; pause et alerte après 5 échecs ; ces erreurs ne consomment pas les 3 essais d'un email
- [x] Limites de débit par Fournisseur (requêtes/minute, appels simultanés ; 60/min et 4 par défaut, 1 pour un modèle local), partagées par toutes les tâches
- [x] Écrans « emails en échec » (relance manuelle) et « Boîtes en pause »
- [x] Tests des transitions d'état

## Comments

- Classement des erreurs du Fournisseur : 408, 409, 429, 5xx et injoignable sont **passagers** ; les autres (401, 400, réponse non conforme) sont **définitifs**. `Retry-After` est lu en secondes ou en date HTTP.
- Une erreur passagère arrête le Passage **sans consommer l'email** (le curseur ne bouge pas) et pose une attente `backoff_until` (30 s, 60 s… plafonné à 15 min, au moins `Retry-After`). Le planificateur ignore la Boîte jusque-là. Au 5ᵉ échec consécutif, la Boîte passe en pause avec une raison, visible sur le tableau de bord et dans « À surveiller ».
- Une erreur définitive enregistre une décision `failed` ; l'email est réessayé en tête des 3 Passages suivants (4 essais au total), puis passe `abandoned`. La relance manuelle remet le compteur à zéro et lance un Passage tout de suite, par la file de la Boîte.
- Identifiants refusés, certificat changé, TLS absent : pause immédiate, levée automatiquement dès qu'un paramètre de connexion est modifié. Serveur injoignable ou coupure en cours de Passage : traité comme passager.
- Le Passage manuel est refusé (409) sur une Boîte en pause : il faut d'abord la reprendre.
- Limites de débit : un limiteur en mémoire par Fournisseur (fenêtre glissante d'une minute et sémaphore), partagé par les Passages, les essais de Profil et la validation de modèle. Est « local » : `localhost`, `*.local`, nom sans point (service Docker), 127/8, 10/8, 172.16/12, 192.168/16, `::1`. La liste des modèles n'est pas limitée (ce n'est pas un appel de modèle). Réglage dans le formulaire du Fournisseur ; vide = valeurs par défaut.
- Nouvel écran « À surveiller » (Boîtes en pause, attentes en cours, emails en échec ou abandonnés, avec Relancer / Reprendre).
- Tests : `backoff` (core), `rate-limiter` (horloge simulée), classement HTTP dans `provider-client`, `resilience.test.ts` (GreenMail : réessais/abandon/relance, 503 ×5 → pause → reprise, mot de passe refusé → pause → correction), filtre du planificateur, `provider-limits.test.ts` (pic de concurrence mesuré par le faux serveur), parcours Playwright `surveillance.pw.ts`.
