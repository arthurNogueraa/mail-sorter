# 05: Boîtes IMAP

**What to build:** L'administrateur peut enregistrer une Boîte IMAP standard (identifiant et mot de passe sur TLS), tester la connexion, voir ses dossiers et choisir ses Dossiers surveillés et son Dossier racine. Référence : PRD §3.1.

**Blocked by:** 03 « Secrets chiffrés et clé maîtresse »

**Status:** done

- [x] TLS obligatoire (993 ou STARTTLS) ; un certificat auto-signé n'est accepté que si l'admin l'épingle (empreinte enregistrée)
- [x] Le test de connexion rapporte les capacités (MOVE, UIDPLUS…) et liste les dossiers, noms accentués compris
- [x] Dossiers surveillés (INBOX par défaut) et Dossier racine optionnel enregistrés
- [x] Le mot de passe est un secret en écriture seule
- [x] Une Boîte dont le mot de passe est « à ressaisir » (clé maîtresse perdue) est en pause et le signale, jusqu'à ressaisie
- [x] Tests contre un serveur IMAP de test en conteneur (GreenMail ou Dovecot)

## Comments

2026-12-11 : implémenté en TDD sur 3 seams validés : connexion IMAP contre GreenMail, API HTTP, commande CLI de dev.
- **Connexion** (`testImapConnection`, imapflow) :
  - TLS implicite : une sonde lit d'abord le certificat. S'il n'est pas reconnu par une autorité, la connexion est refusée avec son empreinte SHA-256.
  - Une fois l'empreinte épinglée, seule cette empreinte est acceptée. Le certificat observé sert d'autorité et `checkServerIdentity` compare l'empreinte pendant la poignée de main TLS, donc **avant** l'envoi des identifiants.
  - STARTTLS : une sonde en clair lit seulement la bannière et `CAPABILITY`. Sans STARTTLS, la connexion est refusée (`no-tls`) et rien d'autre n'est envoyé.
  - Le test rapporte les capacités (`IMAP4REV1`, `MOVE`, `UIDPLUS`…) et les dossiers, accents compris. Erreurs typées : `untrusted-certificate`, `auth`, `no-tls`, `unreachable`.
- **API** :
  - routes `GET/POST /api/mailboxes`, `GET/PATCH/DELETE /api/mailboxes/:id`, `POST /api/mailboxes/test` (réglages non enregistrés, pour le formulaire) et `POST /api/mailboxes/:id/test` ;
  - INBOX est surveillé par défaut, et au moins un Dossier surveillé est exigé ; le Dossier racine est optionnel ;
  - le mot de passe est en écriture seule ;
  - l'état passe à `paused` (« Identifiants à ressaisir. ») tant que le mot de passe est `needs-reentry`, puis redevient actif après ressaisie.
- **CLI de dev** : `mail-sorter mailboxes list | test <id> --data-dir …`.
- **Tests** : GreenMail 2.1.8 en conteneur, avec authentification réellement active (il faut retirer `greenmail.auth.disabled`, dont la seule présence coupe l'authentification). On attend les bannières IMAP et IMAPS avant de tester. Les tests sont sautés, avec un message, si Docker est absent, par exemple sur le runner macOS de la CI. Résultat : 86 tests verts, stables sur 3 exécutions. Biome, `tsc` et Docker OK.
- **Écart TDD** : l'état « en pause » a été codé au cycle 4, avant son test (cycle 6).
- **Limites** :
  - pas d'épinglage de certificat en STARTTLS en v1, seule une autorité reconnue est acceptée ;
  - un certificat signé par une autorité privée (et non auto-signé) n'est pas épinglable en l'état ;
  - pas encore d'authentification de l'API (ticket « UI de base et accès Docker »).
