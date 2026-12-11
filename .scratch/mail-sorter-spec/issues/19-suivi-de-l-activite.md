# Suivi de l'activité : journal, alertes et coûts

Type: grilling
Status: resolved
Blocked by: —

## Question

Que montre l'UI pour suivre ce que fait mail-sorter, et comment l'admin Docker est-il prévenu d'un problème ? À trancher : écran du journal des décisions (filtres, recherche, lien vers le Banc d'essai pour ajouter un email à un Jeu de données) ; écrans « emails en échec » et « Boîtes en pause » ; tableau de bord d'accueil ; suivi des coûts LLM (par Boîte, par Profil, par jour, budget d'alerte ?) ; en Docker, sans notification système : alertes et résumé quotidien par e-mail (via quel envoi ? l'app ne fait que de l'IMAP), webhook, ou seulement dans l'UI ; logs du conteneur (format, niveau). Contexte : [Cycle de traitement d'une Boîte](06-cycle-de-traitement-boite.md), [Comportement de l'app installée en arrière-plan](15-app-installee-arriere-plan.md).

## Answer

Décidé avec l'utilisateur le 2026-12-11.

- **Alertes et résumé quotidien** : un bandeau et une pastille dans l'UI, plus un **webhook optionnel** (JSON générique, compatible ntfy, Gotify, Discord, Slack, n8n…), disponible **dans les deux formes**. Dans l'app installée, il s'ajoute aux notifications système. **Aucun envoi d'e-mail** : l'app reste en IMAP, sans SMTP.
- **Coûts LLM** :
  - suivis par jour, Boîte, Profil et Fournisseur. Pour OpenRouter, c'est le coût réel (`usage.cost`) ; pour les autres Fournisseurs, les tokens sont multipliés par une **table de prix modifiable** ;
  - **budget mensuel optionnel par Fournisseur** : alerte à 80 %, Passages suspendus à 100 % jusqu'au mois suivant ou à une hausse du budget.
- **Tableau de bord** :
  - une carte par Boîte : Profil actif, mode réel ou simulation, dernier et prochain Passage, alertes ;
  - les compteurs du jour : emails rangés, laissés en place, en échec ;
  - le coût du mois ;
  - les dernières décisions.
- **Journal des décisions** :
  - **filtres et recherche** : Boîte, Catégorie, Action, statut (rangé, en place, échec, simulé), période, expéditeur ou sujet ;
  - **détail d'une décision** : scores par Catégorie, justification, Version de Profil, prompt envoyé (masqué si l'option est active), coût, durée ;
  - **ajout à un Jeu de données** ;
  - **annulation d'une Action**. L'email revient dans son dossier d'origine s'il est encore dans le dossier de destination. Le registre le marque « annulé », et il ne sera jamais retraité automatiquement. L'UI propose ensuite de l'ajouter à un Jeu de données avec les bonnes Catégories.
- **Logs techniques** : du texte lisible par défaut, en JSON avec `--log-format json`. Le niveau se règle dans l'UI. Jamais de secret ni de contenu d'email dans les logs.
