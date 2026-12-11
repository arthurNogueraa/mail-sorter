# 03: Secrets chiffrés et clé maîtresse

**What to build:** Les mots de passe IMAP et clés de Fournisseurs sont stockés chiffrés et ne ressortent jamais de l'API. La clé maîtresse est générée au premier lancement (fichier séparé dans le répertoire de données pour Docker ; le trousseau système viendra avec l'app installée). Référence : PRD §3.6, ticket de carte « Stockage des secrets et identifiants ».

**Blocked by:** 02 « Base SQLite et migrations sûres »

**Status:** ready-for-agent

- [ ] Au premier lancement, une clé maîtresse aléatoire est générée et stockée hors de la base
- [ ] Les secrets sont chiffrés en AES-256-GCM ; la base copiée seule ne révèle aucun secret
- [ ] Aucune route d'API ne renvoie un secret en clair ; seuls `••••` + 4 derniers caractères sont exposés pour les clés
- [ ] Si la clé est introuvable, l'app démarre, génère une nouvelle clé et marque les secrets existants « à ressaisir »
- [ ] Une rotation re-chiffre tous les secrets dans une transaction
- [ ] Aucun secret n'apparaît dans les logs (test dédié)
