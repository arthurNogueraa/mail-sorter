# Découpage de la construction en lots et rédaction de la spec

Type: grilling
Status: resolved
Blocked by: 18, 19, 20

## Question

Dans quel ordre construire mail-sorter, et sous quelle forme livrer la spec finale (la destination de cette carte) ? À trancher : lots livrables de bout en bout (ex. 1. cœur IMAP + Boîte + Mode simulation en CLI ; 2. Profil + appel LLM + Stratégie ; 3. Planification + journal ; 4. UI ; 5. Banc d'essai ; 6. app installée Tauri ; 7. CI et distribution) ; ce qui constitue la v1 minimale utilisable ; forme de la spec (un PRD unique dans le dépôt qui renvoie aux tickets de la carte, puis `/to-tickets`) ; initialisation du dépôt git et du monorepo.

## Answer

Décidé avec l'utilisateur le 2026-12-11.

- **Ordre de construction** : le cœur d'abord, l'UI ensuite, en 7 lots livrables de bout en bout :
  1. Socle ;
  2. Décider ;
  3. Ranger ;
  4. UI ;
  5. Banc d'essai ;
  6. App installée ;
  7. Distribution.
- **v1 (première Release publique)** : **les 7 lots**, Docker et applications installables ensemble.
- **Spec** : [docs/spec/PRD.md](../../../docs/spec/PRD.md) synthétise toutes les décisions et renvoie aux tickets de cette carte. Prochaine étape : `/to-tickets` pour découper chaque lot en tickets d'implémentation.
- **Dépôt** : `git init` local avec un premier commit (CONTEXT.md, ADR, PRD, carte, prototypes sans binaires ni identifiants), licence AGPL-3.0. Pas de dépôt GitHub créé, rien de poussé.
