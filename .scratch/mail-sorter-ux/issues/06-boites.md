# 06: Boîtes

**What to build:** L'écran Boîtes montre chaque Boîte avec son état (active, simulation, en pause, en erreur), son prochain Passage et ses actions, et l'ajout d'une Boîte devient un parcours guidé.

**Blocked by:** 02 « Coquille, navigation et palette de commandes »

**Status:** done

- [x] Cartes ou lignes de Boîte avec état et actions
- [x] Ajout guidé : adresse, test de connexion, empreinte, dossiers
- [x] Rattrapage accessible depuis la Boîte

## Comments

- Carte : pastille d'état en un mot, du plus bloquant au plus normal (« En pause : … », « Sans Profil », « Non activée », « Simulation », « Tri actif ») ; identifiant, serveur, certificat épinglé et mot de passe masqué en sous-titre ; faits en grille (Profil actif, Mode avec interrupteur, Dossiers surveillés, Prochain passage) ; actions en pied : **Trier maintenant** (nouveau, lance un Passage par la file de la Boîte), Tester, Modifier, Supprimer (discret, avec confirmation).
- Ajout guidé en étapes numérotées : 1. Connexion (identifiant et mot de passe d'abord ; réglages du serveur repliés quand le fournisseur est reconnu), 2. Dossiers à surveiller (après un test réussi), puis Enregistrer, désactivé tant que la connexion n'a pas été testée.
- `imapPresetFor` (testé) : serveur IMAP déduit de l'adresse pour Gmail, Outlook/Hotmail, Yahoo, iCloud, Orange, Free, SFR, La Poste, GMX ; avertissement « mot de passe d'application » pour Gmail, Yahoo et iCloud (IMAP standard, sans OAuth). Un serveur saisi à la main n'est jamais remplacé.
- Le nom de la Boîte devient facultatif (l'identifiant sert de nom par défaut).
- Rattrapage replié sous « Rattraper l'historique », ouvert d'office si un Rattrapage est en cours ou en pause.
- Le formulaire est aussi celui de l'assistant de premier lancement : mêmes libellés, qui profite des mêmes améliorations.
