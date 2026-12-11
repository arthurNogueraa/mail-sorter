# Vérifier MOVE, mots-clés et UIDPLUS sur Gmail et Exchange Online

Type: task
Status: resolved
Blocked by: —

## Question

Sur un compte Gmail et un compte Microsoft 365 (Exchange Online) de test, relever les capacités réellement annoncées (`CAPABILITY`, `PERMANENTFLAGS` d'un dossier) et vérifier : MOVE (l'email quitte-t-il bien INBOX sur Gmail ?), pose d'un mot-clé personnalisé, UIDPLUS, création d'un sous-dossier avec accents. HITL : l'humain fournit les comptes de test, l'agent écrit et lance le script. Le résultat alimente « Cycle de traitement d'une Boîte » et « Authentification Gmail et Microsoft 365 ».

## Answer

**Hors périmètre** (décision de l'utilisateur, 2026-12-11) : mail-sorter ne dépend d'aucun fournisseur de messagerie. Il parle **IMAP standard** (RFC 3501/9051 avec les extensions courantes MOVE, UIDPLUS, détectées via `CAPABILITY`), avec une authentification par **identifiant et mot de passe** sur TLS, comme n'importe quel client IMAP open source. Pas d'OAuth2, pas de code spécifique à Gmail ou à Microsoft. Un compte Gmail reste utilisable par mot de passe d'application s'il en offre un. Microsoft 365 et Outlook.com, qui imposent OAuth2, ne sont donc pas pris en charge.
