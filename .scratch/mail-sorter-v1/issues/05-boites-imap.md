# 05: Boîtes IMAP

**What to build:** L'administrateur peut enregistrer une Boîte IMAP standard (identifiant et mot de passe sur TLS), tester la connexion, voir ses dossiers et choisir ses Dossiers surveillés et son Dossier racine. Référence : PRD §3.1.

**Blocked by:** 03 « Secrets chiffrés et clé maîtresse »

**Status:** ready-for-agent

- [ ] TLS obligatoire (993 ou STARTTLS) ; un certificat auto-signé n'est accepté que si l'admin l'épingle (empreinte enregistrée)
- [ ] Le test de connexion rapporte les capacités (MOVE, UIDPLUS…) et liste les dossiers, noms accentués compris
- [ ] Dossiers surveillés (INBOX par défaut) et Dossier racine optionnel enregistrés
- [ ] Le mot de passe est un secret en écriture seule
- [ ] Une Boîte dont le mot de passe est « à ressaisir » (clé maîtresse perdue) est en pause et le signale, jusqu'à ressaisie
- [ ] Tests contre un serveur IMAP de test en conteneur (GreenMail ou Dovecot)
