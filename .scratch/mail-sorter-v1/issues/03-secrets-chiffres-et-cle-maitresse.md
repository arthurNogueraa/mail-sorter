# 03: Secrets chiffrés et clé maîtresse

**What to build:** Les mots de passe IMAP et clés de Fournisseurs sont stockés chiffrés et ne ressortent jamais de l'API. La clé maîtresse est générée au premier lancement (fichier séparé dans le répertoire de données pour Docker ; le trousseau système viendra avec l'app installée). Référence : PRD §3.6, ticket de carte « Stockage des secrets et identifiants ».

**Blocked by:** 02 « Base SQLite et migrations sûres »

**Status:** done

- [x] Au premier lancement, une clé maîtresse aléatoire est générée et stockée hors de la base
- [x] Les secrets sont chiffrés en AES-256-GCM ; la base copiée seule ne révèle aucun secret
- [x] Aucune route d'API ne renvoie un secret en clair ; seuls `••••` + 4 derniers caractères sont exposés pour les clés (le coffre n'expose que `describe()` ; les routes viendront avec « Fournisseurs LLM » et « Boîtes IMAP »)
- [x] Si la clé est introuvable, l'app démarre, génère une nouvelle clé et marque les secrets existants « à ressaisir »
- [x] Une rotation re-chiffre tous les secrets dans une transaction
- [x] Aucun secret n'apparaît dans les logs (test dédié)

## Comments

2026-12-11 : implémenté en TDD sur 3 seams validés : coffre de secrets, stockage de la clé en fichier, binaire de bout en bout.
- **Stockage de la clé** : interface `KeyStore` (`read`, `write`, `describe`). Pour Docker, `FileKeyStore` écrit `master.key` (base64, droits 600) à côté de la base. Le trousseau système viendra avec l'app installée.
- **Coffre** (`openSecretVault`) :
  - chiffrement AES-256-GCM, avec un IV aléatoire par écriture, dans la table `secrets` (migration `0001_secrets`) ;
  - `describe()` est la seule vue exposable : `••••` + 4 derniers caractères pour une clé, `••••` pour un mot de passe ;
  - `reveal()` est réservé à l'usage interne.
- **Clé perdue** : une empreinte HMAC de la clé est gardée dans `_app_meta`. Si la clé est absente ou différente, une nouvelle clé est générée et tous les secrets passent `needs_reentry`. `reveal()` lève alors `SecretNeedsReentryError`, et une nouvelle saisie rétablit le secret.
- **Rotation** : tous les secrets sont rechiffrés dans une transaction, et la clé n'est écrite qu'en dernier. Si cette écriture échoue, rien ne change (testé).
- **Binaire** : il crée `master.key` au premier lancement et annonce la perte de la clé. Le test dédié vérifie qu'un secret n'apparaît jamais dans la sortie.
- **Vérifications** : 35 tests verts, Biome, `tsc` et Docker OK.
- **Reporté** : le message de perte de clé annonce que les Boîtes sont mises en pause. Cette mise en pause est à implémenter avec « Boîtes IMAP » et la Planification ; j'ai ajouté un critère au ticket « Boîtes IMAP ».
