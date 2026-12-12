# mail-sorter

Outil auto-hébergé qui surveille une ou plusieurs boîtes IMAP et range leurs emails selon les décisions d'un modèle de langage, avec un banc d'essai pour comparer les paramétrages.

## Connexions

**Boîte** :
Un compte IMAP connecté à l'application, avec ses dossiers surveillés, sa planification et son Profil de décision actif.
_À éviter_ : compte, adresse, mailbox

**Fournisseur** :
Un point d'accès à des modèles de langage et ses identifiants. Par défaut, les modèles de décision d'OpenRouter ; en option avancée, un point d'accès OpenAI-compatible (dont les modèles locaux) ou Anthropic.
_À éviter_ : provider, API

**Modèle de décision** :
Un modèle spécialisé pour classer, noter ou étiqueter une entrée, sans produire de texte libre (catalogue « decisions » d'OpenRouter). Il répond à une question oui/non par Catégorie par une probabilité, qui sert de score.
_À éviter_ : classifieur, modèle de classification

**Dossier surveillé** :
Un dossier d'une Boîte dont les nouveaux emails sont soumis au Profil actif (INBOX par défaut).
_À éviter_ : dossier source, dossier d'entrée

**Passage** :
Une exécution du traitement d'une Boîte, déclenchée par sa Planification, qui examine les emails arrivés depuis le Passage précédent.
_À éviter_ : run, cycle, exécution

**Passage de reprise** :
Le Passage unique qu'une Boîte effectue au démarrage ou au réveil quand des créneaux de sa Planification ont été manqués.
_À éviter_ : rattrapage (réservé à l'historique), catch-up

**Pause globale** :
La suspension temporaire de tous les Passages de toutes les Boîtes, décidée par l'administrateur.
_À éviter_ : arrêt, désactivation

**Rattrapage** :
Un traitement lancé à la main sur les emails antérieurs à l'activation d'une Boîte, pour une période choisie.
_À éviter_ : backfill, retraitement

**Dossier racine** :
Un préfixe optionnel, propre à une Boîte, sous lequel sont créés tous les dossiers de destination.
_À éviter_ : dossier parent, base

**Planification** :
La fréquence (expression cron) à laquelle une Boîte est contrôlée.
_À éviter_ : cron, schedule

**Sauvegarde complète** :
Un fichier unique, chiffré par une phrase de passe, qui contient toute l'installation (Boîtes, Fournisseurs avec leurs secrets, Profils, Jeux de données, journal) et sert à restaurer ou à migrer entre l'app installée et Docker.
_À éviter_ : backup, export (réservé aux Profils)

## Décision

**Profil de décision** :
Un paramétrage interchangeable : Fournisseur, modèle, instructions, liste de Catégories et Stratégie de rangement. Une Boîte a exactement un Profil actif ; un Profil peut servir à plusieurs Boîtes.
_À éviter_ : config, configuration, règle

**Version de Profil** :
Un état figé d'un Profil de décision, créé à chaque modification ; Comparaisons et journal désignent toujours une version précise.
_À éviter_ : révision, historique

**Exemple épinglé** :
Un email étiqueté (d'un Jeu de données, ou issu d'une Correction) que le Profil montre au modèle comme modèle de réponse ; il est exclu de l'évaluation de ce Profil.
_À éviter_ : few-shot, échantillon

**Catégorie** :
Une étiquette que le modèle peut attribuer à un email, définie par un nom, une description et une place dans l'arbre des Catégories du Profil. Le modèle vise une feuille ; un parent n'est attribué qu'en repli. Un email peut recevoir plusieurs Catégories.
_À éviter_ : label, tag, classe

**Gabarit de chemin** :
Le modèle du dossier de destination d'une Catégorie (ex. `Pro/Factures/{domaine}`), hérité du parent par défaut. Il peut aussi valoir « rester en place ».
_À éviter_ : règle, chemin, pattern

**Stratégie de rangement** :
La partie d'un Profil de décision qui transforme les Catégories attribuées à un email en Action : Gabarits de chemin, priorité (l'ordre de l'arbre), seuil, dossier de repli et alias de domaines.
_À éviter_ : routage, mapping

**Action** :
Ce qui est réellement fait sur l'email dans la Boîte : déplacement vers un dossier (créé au besoin), ou rien.
_À éviter_ : opération

**Annulation** :
Le retour d'un email dans son dossier d'origine, demandé par l'administrateur après une Action ; l'email n'est plus jamais traité automatiquement.
_À éviter_ : undo, rollback

**Correction** :
Le rangement d'un email dans une autre Catégorie, décidé par l'utilisateur depuis l'Activité (« Ranger ailleurs ») : l'email est déplacé et devient un Exemple épinglé du Profil. Elle s'annule comme elle se fait.
_À éviter_ : reclassement, override

**À vérifier** :
Un email laissé en place parce qu'aucune Catégorie n'atteint le seuil : celui dont l'avis de l'utilisateur améliore le plus le tri.
_À éviter_ : incertain, en attente

**Aperçu** :
Le classement, par un Profil, des derniers emails d'une Boîte avant son activation : rien n'est déplacé ni enregistré, seuls les appels au modèle ont lieu.
_À éviter_ : prévisualisation, test à blanc

**Mode de tri** :
Ce que fait une Boîte de ses décisions. **Simulation** : elles sont journalisées sans qu'aucune Action ne soit exécutée. **Avec validation** : chaque Action devient une Proposition qui attend l'accord de l'utilisateur. **Automatique** : les Actions sont exécutées sans validation, à chaque Passage planifié ; un email À vérifier reste en place.
_À éviter_ : dry-run, test, mode réel

**Proposition** :
Une décision prise en mode Avec validation, dont l'Action n'est exécutée que si l'utilisateur l'accepte ; refusée, elle devient une Correction (« laisser en place »).
_À éviter_ : suggestion, brouillon

**Piste d'amélioration** :
Un signe, tiré des 30 derniers jours, qu'un Profil se trompe (Corrections, Annulations, emails À vérifier, deux Catégories souvent confondues), avec l'action conseillée pour l'affiner.
_À éviter_ : insight, recommandation IA

## Banc d'essai

**Jeu de données** :
Un ensemble d'emails (importés d'une Boîte ou de fichiers) que l'utilisateur a étiquetés à la main avec les Catégories attendues.
_À éviter_ : dataset, corpus

**Pré-étiquetage** :
Des Catégories suggérées par un Profil pour les emails d'un Jeu de données, que l'utilisateur valide ou corrige ; une suggestion ne compte qu'une fois validée.
_À éviter_ : auto-étiquetage, prédiction

**Comparaison** :
L'exécution de plusieurs Profils de décision sur un même Jeu de données pour mesurer lequel retrouve le mieux les étiquettes attendues.
_À éviter_ : test A/B, benchmark (pour l'objet ; « Banc d'essai » désigne la rubrique)
