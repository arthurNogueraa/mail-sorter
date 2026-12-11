# Limites de débit IMAP et gros Rattrapages

Type: grilling
Status: resolved
Blocked by: —

## Question

Comment éviter de se faire limiter ou bloquer par un serveur IMAP, surtout lors d'un Rattrapage de plusieurs milliers d'emails ? À trancher : une seule connexion IMAP par Boîte ou plusieurs ; cadence et taille des lots pendant un Rattrapage (et pause entre lots) ; réaction aux erreurs de type « trop de connexions » ou au throttling (attente exponentielle, mise en pause) ; Rattrapage interrompu (reprise là où il s'est arrêté) ; partage du parallélisme global entre Passages et Rattrapages ; limites de débit du Fournisseur LLM pendant un Rattrapage. Contexte : [Cycle de traitement d'une Boîte](06-cycle-de-traitement-boite.md).

## Answer

Décidé avec l'utilisateur le 2026-12-11.

- **Une seule connexion IMAP par Boîte.** Tout ce qui touche une Boîte passe par une **file unique** par Boîte : Passages, Passages de reprise, Rattrapages, imports du Banc d'essai, Annulations. La limite globale de Boîtes en parallèle (3 en Docker, 2 dans l'app installée) s'applique par-dessus.
- **Rattrapage** :
  - traité par **lots de 50 emails** (réglable), avec une **pause de 30 s** entre deux lots ;
  - les **Passages planifiés passent en priorité** et s'intercalent entre les lots ;
  - la **progression est enregistrée**, donc un Rattrapage interrompu (arrêt, veille, mise à jour) reprend là où il s'était arrêté ;
  - boutons pause, reprise et annulation dans l'UI.
- **Surcharge** (IMAP « trop de connexions » ou throttling, LLM HTTP 429 ou 5xx) :
  - réessais avec une **attente exponentielle** (30 s, 1 min, 2 min… jusqu'à 15 min), en respectant `Retry-After` ;
  - après **5 échecs consécutifs**, la tâche se met en pause et une alerte est émise ;
  - ces erreurs **ne comptent pas** dans les 3 essais d'un email.
- **Débit vers les Fournisseurs** : requêtes par minute et appels simultanés réglables par Fournisseur. Par défaut : **60 par minute et 4 simultanés**, ou **1 simultané** pour un modèle local (Ollama, LM Studio). La limite est **partagée** entre toutes les Boîtes, Rattrapages et Comparaisons.
