# Stockage des secrets et identifiants

Type: grilling
Status: resolved
Blocked by: —

## Question

Comment stocker et protéger les mots de passe IMAP et les clés des Fournisseurs ? Contrainte : tout se saisit dans l'application, rien par variable d'environnement ni au build. À trancher : chiffrement au repos avec une clé maîtresse générée au premier lancement (stockée dans le volume ? dérivée du mot de passe admin ?) et ce que ça implique pour les sauvegardes et la restauration ; rotation et affichage masqué dans l'UI ; ce qui sort (ou non) dans un export de Profil.

## Answer

Décidé avec l'utilisateur le 2026-12-11.

- **Chiffrement au repos** : mots de passe IMAP et clés des Fournisseurs chiffrés en AES-256-GCM dans SQLite, avec une **clé maîtresse générée au premier lancement**. Pour l'app installée, la clé est rangée dans le **trousseau du système** (Keychain, Windows Credential Manager, Secret Service). Pour Docker, c'est un **fichier séparé dans le volume** de données. Un redémarrage ne demande aucune intervention, donc la Planification reprend seule.
- **Clé perdue** : l'app démarre quand même et génère une nouvelle clé. Elle **met les Boîtes en pause** et marque Boîtes et Fournisseurs « identifiants à ressaisir ». Profils, Jeux de données et journal restent intacts.
- **Rotation** : un bouton dans les réglages génère une nouvelle clé et re-chiffre tous les secrets en une transaction.
- **UI en écriture seule** : un secret n'est **jamais renvoyé par l'API** ni affiché (`••••` et les 4 derniers caractères pour une clé). On peut le remplacer et tester la connexion, jamais le relire. Aucun secret dans les journaux.
- **Sauvegarde et migration** (local ↔ Docker) : un **export complet** en un seul fichier (base et secrets), **chiffré par une phrase de passe** choisie à l'export. L'import re-chiffre les secrets avec la clé de l'installation cible.
- **Export d'un Profil de décision** : il ne contient **jamais** de secret. Le Fournisseur y est référencé par son nom.
- **Connexion IMAP** : **TLS obligatoire** (993 implicite ou STARTTLS), jamais de mot de passe en clair. Un certificat auto-signé n'est accepté que si l'admin coche « faire confiance à ce certificat » pour cette Boîte ; son empreinte est alors épinglée.
