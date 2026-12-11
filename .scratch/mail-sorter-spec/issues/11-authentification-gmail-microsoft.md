# Authentification Gmail et Microsoft 365 dans un outil auto-hébergé

Type: grilling
Status: resolved
Blocked by: —

## Question

Comment un administrateur connecte-t-il une Boîte Gmail ou Microsoft 365 alors que tout se paramètre dans l'application et que celle-ci tourne chez lui (Docker ou app installée) ? À trancher : mots de passe d'application (Gmail avec 2FA) en v1, ou OAuth2 dès le départ ; si OAuth2, qui crée l'application cliente (l'administrateur dans sa propre console Google Cloud ou Entra, guidé par l'UI, ou une application fournie par le projet) ; comment vivre avec la limite des refresh tokens de 7 jours en mode « Testing » côté Google ; flux de redirection quand l'app tourne sur `localhost` ou sur un serveur sans HTTPS. Faits de départ : [Bibliothèques IMAP](01-bibliotheques-imap.md).

## Answer

**Hors périmètre** (décision de l'utilisateur, 2026-12-11) : mail-sorter ne dépend d'aucun fournisseur de messagerie. Il parle **IMAP standard** (RFC 3501/9051 avec les extensions courantes MOVE, UIDPLUS, détectées via `CAPABILITY`), avec une authentification par **identifiant et mot de passe** sur TLS, comme n'importe quel client IMAP open source. Pas d'OAuth2, pas de code spécifique à Gmail ou à Microsoft. Un compte Gmail reste utilisable par mot de passe d'application s'il en offre un. Microsoft 365 et Outlook.com, qui imposent OAuth2, ne sont donc pas pris en charge.
