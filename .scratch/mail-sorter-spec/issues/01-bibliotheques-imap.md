# Bibliothèques IMAP : capacités et limites par écosystème

Type: research
Status: resolved
Blocked by: —

## Question

Pour Python, TypeScript/Node et PHP, quelles bibliothèques IMAP maintenues couvrent nos besoins : lecture (en-têtes, corps, suivi par UID/UIDVALIDITY), création de dossiers (séparateur hiérarchique, encodage UTF-7 modifié), déplacement (`MOVE` RFC 6851, sinon repli COPY+EXPUNGE avec `UIDPLUS`), pose de mots-clés (keywords/flags personnalisés) et authentification OAuth2 (XOAUTH2) pour Gmail et Microsoft 365 ? Quelles particularités Gmail (libellés exposés comme dossiers) et Microsoft faut-il connaître ? Sortie : un tableau comparatif sourcé, enregistré dans `research/01-bibliotheques-imap.md`.

## Answer

Détail et sources : [research/01-bibliotheques-imap.md](../research/01-bibliotheques-imap.md).

- **Node : imapflow** (2.12.2) est la plus complète : MOVE avec repli sûr, encodage UTF-7 modifié automatique, XOAUTH2, libellés Gmail. Piège : un mot-clé que le serveur n'autorise pas est ignoré sans erreur, il faut lire PERMANENTFLAGS avant.
- **Python : imapclient** (4.3.0). Pas de repli quand MOVE manque, il faut l'écrire soi-même (COPY, puis flag `\Deleted`, puis UID EXPUNGE). imap-tools purge implicitement. aioimaplib est bas niveau et sous GPL-3.0.
- **PHP : directorytree/imapengine** (v1.27.1), sans gestion des libellés Gmail. webklex/php-imap n'est plus maintenu activement. ddeboer/imap est à écarter (dépend d'ext-imap, retiré de PHP 8.4, et n'a pas OAuth2).
- **Microsoft** : Exchange ne prend pas en charge les mots-clés personnalisés, donc l'idempotence ne peut pas reposer sur un mot-clé IMAP. La basic auth est coupée, OAuth2 est obligatoire.
- **Gmail** : le scope `https://mail.google.com/` est restreint, et une app Google en mode « Testing » reçoit des refresh tokens valables 7 jours. Déplacer un message revient à changer ses libellés. `X-GM-MSGID` sert d'identifiant stable.
- **À vérifier sur de vrais comptes** : MOVE sur Gmail, capacités d'Exchange Online (PERMANENTFLAGS, MOVE, UIDPLUS).
