# Bibliothèques IMAP : capacités et limites par écosystème

Ticket : `issues/01-bibliotheques-imap.md`. Recherche faite le 2026-12-11.

Méthode : la doc officielle de chaque bibliothèque, et surtout **son code source à la version publiée** (tarball npm, tags GitHub/Packagist, fichiers PyPI/GitHub), plus les RFC et les docs Google et Microsoft. Les dates de release viennent des API PyPI, npm, Packagist et GitHub, interrogées le 2026-12-11.

## TL;DR

- **Node : `imapflow`** couvre tout nativement : MOVE avec repli, UID EXPUNGE si UIDPLUS, UTF-7 modifié automatique, PERMANENTFLAGS respecté, XOAUTH2/OAUTHBEARER, X-GM-LABELS. C'est la bibliothèque la plus complète des trois écosystèmes.
- **Python : `imapclient`** est le meilleur socle : synchrone, API riche, helpers Gmail, OAuth2. Il n'a pas de repli MOVE, mais `copy` + `add_flags(\Deleted)` + `uid_expunge` suffisent à l'écrire. `imap-tools` est plus haut niveau mais a des effets de bord gênants. `aioimaplib` est bas niveau et sous licence GPL-3.0.
- **PHP : `directorytree/imapengine`** est le plus actif et le plus propre. `webklex/php-imap` stagne depuis 2025 et a deux pièges (voir plus bas). Il faut écarter `ddeboer/imap`, qui dépend de `ext-imap` (c-client) : retiré du cœur de PHP, pas d'OAuth2.
- **Microsoft Exchange ne prend pas en charge les mots-clés définis par le client.** La pose de keywords n'est donc pas portable, et il faut prévoir un repli (dossier, ou état local en base).
- **Gmail** : le scope `https://mail.google.com/` est *restreint*. Une app Google en mode « Testing » reçoit des refresh tokens qui expirent au bout de 7 jours. C'est un vrai sujet pour un outil auto-hébergé.

## Rappels protocolaires (ce qu'on attend d'une bibliothèque)

| Besoin | Référence | Point clé |
|---|---|---|
| Suivi par UID | [RFC 3501 §2.3.1.1](https://www.rfc-editor.org/rfc/rfc3501#section-2.3.1.1) | Le couple (mailbox, UIDVALIDITY, UID) identifie un message. Si UIDVALIDITY change, il faut tout resynchroniser. |
| Noms de dossiers | [RFC 3501 §5.1.3](https://www.rfc-editor.org/rfc/rfc3501#section-5.1.3) | Les noms non ASCII sont encodés en UTF-7 modifié, sauf si `UTF8=ACCEPT` est activé ([RFC 6855](https://www.rfc-editor.org/rfc/rfc6855)) ou en IMAP4rev2 ([RFC 9051](https://www.rfc-editor.org/rfc/rfc9051)). Le séparateur hiérarchique vient de `LIST` ou `NAMESPACE`. |
| Mots-clés | [RFC 3501 §7.1 (PERMANENTFLAGS)](https://www.rfc-editor.org/rfc/rfc3501#section-7.1) | Un `\*` dans PERMANENTFLAGS signifie que le client peut créer de nouveaux mots-clés. |
| Déplacement | [RFC 6851](https://www.rfc-editor.org/rfc/rfc6851) | `MOVE` équivaut à COPY + STORE `\Deleted` + UID EXPUNGE, mais de façon atomique. L'émulation n'est pas atomique, et un EXPUNGE simple supprime aussi des messages `\Deleted` qui n'étaient pas concernés (§1). Le serveur SHOULD renvoyer COPYUID si UIDPLUS est présent (§4.3). |
| Expunge ciblé | [RFC 4315 (UIDPLUS)](https://www.rfc-editor.org/rfc/rfc4315) | `UID EXPUNGE <uids>` ne supprime que les UID donnés. COPYUID/APPENDUID donnent les nouveaux UID. |
| OAuth2 | [Google XOAUTH2](https://developers.google.com/workspace/gmail/imap/xoauth2-protocol), [Microsoft](https://learn.microsoft.com/en-us/exchange/client-developer/legacy-protocols/how-to-authenticate-an-imap-pop-smtp-application-by-using-oauth), [RFC 7628 (OAUTHBEARER)](https://www.rfc-editor.org/rfc/rfc7628) | Les deux fournisseurs utilisent la même trame XOAUTH2 : `base64("user=" U "^Aauth=Bearer " T "^A^A")`. |

## Tableau comparatif

Légende : ✅ natif · 🟡 possible mais à la main ou avec réserve · ❌ absent.

| | **imapclient** (Py) | **imap-tools** (Py) | **aioimaplib** (Py) | **imapflow** (Node) | **webklex/php-imap** | **directorytree/imapengine** (PHP) | **ddeboer/imap** (PHP) |
|---|---|---|---|---|---|---|---|
| Dernière release | 4.3.0, 2026-11-17 | 1.17.2, 2026-12-09 | 2.0.3, 2026-10-13 | 2.12.2, 2026-11-20 | 6.2.0, **2025-04-25** | v1.27.1, 2026-12-04 | 1.24.0, 2026-11-03 |
| Dernier push dépôt | 2026-11-28 | 2026-12-09 | 2026-10-26 | 2026-12-09 | **2025-05-07** | 2026-12-09 | 2026-11-09 |
| Issues ouvertes / étoiles | 58 / 568 | 2 / 851 | 49 / 171 | 0 / 589 | **156** / 458 | 6 / 588 | 76 / 921 |
| Licence | BSD-3-Clause | Apache-2.0 | **GPL-3.0-only** | MIT | MIT | MIT | MIT |
| Modèle | sync, haut niveau | sync (sur `imaplib`), très haut niveau | asyncio, **bas niveau** (réponses brutes) | async/await, haut niveau | sync, protocole pur PHP | sync, protocole pur PHP | **ext-imap (c-client)** |
| En-têtes / corps | ✅ `fetch` (ENVELOPE, BODY[…]) | ✅ objets `MailMessage` parsés | 🟡 `uid('fetch', …)` brut, à parser | ✅ `fetch` (envelope, bodyStructure, source, headers) | ✅ | ✅ (zbateson/mail-mime-parser) | ✅ |
| UID / UIDVALIDITY | ✅ `use_uid=True` par défaut ; `select_folder` renvoie UIDVALIDITY (non garanti par la doc) | ✅ UID partout ; UIDVALIDITY via `folder.status` | 🟡 brut | ✅ `uidValidity` (BigInt) au `mailboxOpen` | ✅ (`folderStatus`, parse `[UIDVALIDITY`) | ✅ (`status`, APPENDUID) | 🟡 via c-client |
| Création de dossier + UTF-7 modifié | ✅ `create_folder`, encodage auto (`folder_encode=True`) | ✅ `folder.create`, `encode_folder` auto ; `FolderInfo.delim` | ❌ à faire soi-même | ✅ `mailboxCreate`, `encodePath` (utf-7-imap, sauf UTF8=ACCEPT/rev2) | ✅ `createFolder` encode en UTF7-IMAP, ⚠️ `expunge=true` par défaut | ✅ `Str::toImapUtf7` dans `folders()->create` | ✅ `mb_convert_encoding(..., 'UTF7-IMAP')` |
| MOVE (RFC 6851) | ✅ `move()`, **sans repli** (MOVE obligatoire) | ✅ MOVE si capability | ✅ `move()` si capability, sinon erreur | ✅ `messageMove` (UID MOVE) | ✅ tente MOVE | ✅ si capability | 🟡 `imap_mail_move` (c-client) |
| Repli COPY+EXPUNGE | 🟡 à écrire : `copy` + `add_flags(\Deleted)` + `uid_expunge` (UIDPLUS) | ✅ copy+delete ; `uid_expunge=True` → UID EXPUNGE (erreur si pas UIDPLUS) | 🟡 à écrire (`expunge(by_uid=True)` dispo) | ✅ COPY + `\Deleted` + EXPUNGE ; **UID EXPUNGE si UIDPLUS**, sinon refuse un EXPUNGE global | ⚠️ COPY + STORE + **EXPUNGE global** (pas UID EXPUNGE) | 🟡 copy + `\Deleted` si UIDPLUS (expunge optionnel, global) ; erreur si ni MOVE ni UIDPLUS | ❌ |
| COPYUID (nouvel UID) | 🟡 réponse brute | ❌ | 🟡 brut | ✅ `uidMap` | ❌ | ✅ (`getUidFromCopy`) | ❌ |
| Mots-clés personnalisés | ✅ `add_flags` (chaînes libres) | ✅ `flag()` accepte les keywords, ⚠️ **appelle `expunge()` après chaque STORE** | 🟡 `store` brut | ✅ `messageFlagsAdd`, ⚠️ **ignore en silence** un flag absent de PERMANENTFLAGS sans `\*` | ⚠️ `Message::setFlag` **préfixe `\`** → keyword invalide ; passer par `getConnection()->store()` | ✅ `flag()` passe la chaîne telle quelle | 🟡 `imap_setflag_full` |
| PERMANENTFLAGS exposé | ✅ (dict SELECT) | 🟡 | 🟡 brut | ✅ `mailbox.permanentFlags` | 🟡 | 🟡 | 🟡 |
| XOAUTH2 | ✅ `oauth2_login` (+ `oauthbearer_login`) | ✅ `xoauth2()` | ✅ `xoauth2()` | ✅ `auth.accessToken` (OAUTHBEARER si dispo, sinon XOAUTH2) | ✅ `authentication: 'oauth'` | ✅ `AUTHENTICATE XOAUTH2` | ❌ (c-client) |
| Gmail X-GM-LABELS | ✅ `get/add/set/remove_gmail_labels` | 🟡 recherche seule (`gmail_label`) | 🟡 brut | ✅ fetch `labels`, `messageFlagsAdd(..., {useLabels:true})`, threadId/emailId | ❌ | ❌ (vu dans le code) | ❌ |
| IDLE | ✅ | ✅ | ✅ | ✅ (auto) | ✅ | non vérifié | ❌ |

### Sources par bibliothèque

**imapclient** (Python) : [PyPI](https://pypi.org/project/IMAPClient/), [dépôt](https://github.com/mjs/imapclient), [référence API](https://imapclient.readthedocs.io/en/master/api.html).
- `oauth2_login(user, access_token, mech='XOAUTH2', vendor=None)` et `oauthbearer_login` sont documentés dans l'API.
- `move()` : « Requires the MOVE capability » ([api](https://imapclient.readthedocs.io/en/master/api.html), [code](https://github.com/mjs/imapclient/blob/master/imapclient/imapclient.py) l. 1512). Il n'y a aucun repli.
- `uid_expunge` : « This requires the UIDPLUS capability. »
- Noms de dossiers : « decoded from modified UTF-7 » ; `self.folder_encode = True` par défaut (code l. 276).
- `select_folder` : seuls `EXISTS`, `FLAGS` et `RECENT` sont garantis. PERMANENTFLAGS et UIDVALIDITY apparaissent dans l'exemple de la doc, sans garantie. Il faut donc gérer leur absence.
- Le délimiteur se lit dans `list_folders()`, qui renvoie des `(flags, delimiter, name)`, ou via `namespace()`.
- Helpers Gmail : « only works with IMAP servers that support the X-GM-LABELS attribute ».

**imap-tools** (Python) : [dépôt](https://github.com/ikvk/imap_tools), [mailbox.py](https://github.com/ikvk/imap_tools/blob/master/imap_tools/mailbox.py), [utils.py](https://github.com/ikvk/imap_tools/blob/master/imap_tools/utils.py), Apache-2.0, Python ≥ 3.8 ([PyPI](https://pypi.org/project/imap-tools/)).
- `move()` : « server side move – MOVE imap command, used when MOVE in capabilities / client side move – copy()+delete() ». Avec `uid_expunge=True`, il fait un UID EXPUNGE et lève `ValueError` sans UIDPLUS. Sinon il fait un EXPUNGE simple qui « removes all "\Deleted" messages in folder, even not in uid_list ».
- `flag()` exécute `self.expunge()` après chaque `UID STORE`. Si un autre client a marqué des messages `\Deleted`, ils sont purgés. C'est un effet de bord à proscrire chez nous : il faut appeler `client.uid('STORE', …)` directement.
- `clean_flags` refuse un mot-clé non système qui commence par `\`, et accepte les autres chaînes.
- Gmail : seulement la clé de recherche `gmail_label` (README). Le STORE X-GM-LABELS passe par le client `imaplib` brut.

**aioimaplib** (Python) : [dépôt](https://github.com/iroco-co/aioimaplib) (passé dans l'organisation Iroco ; les mainteneurs disent que « it is time consuming to maintain the library »), [code](https://github.com/iroco-co/aioimaplib/blob/master/aioimaplib/aioimaplib.py). Licence GPL-3.0-only ([PyPI](https://pypi.org/project/aioimaplib/)), Python 3.10–3.13 testé.
- Le README le présente comme un portage d'`imaplib` sur asyncio, avec des réponses `res, data` brutes.
- `xoauth2()` et `move()` existent ; `move()` refuse si MOVE est absent des capabilities. `store` et `expunge` acceptent `by_uid`.
- Pas de helper UTF-7, et le README liste encore en TODO « STARTTLS and AUTHENTICATE (except with XOAUTH2) ».
- La licence **GPL-3.0** est à évaluer pour un outil distribué.

**imapflow** (Node) : [npm](https://www.npmjs.com/package/imapflow), [dépôt](https://github.com/postalsys/imapflow), [doc](https://imapflow.com/). Code vérifié dans le tarball `imapflow-2.12.2.tgz`, `dist/cjs/` ; le CHANGELOG montre 5 releases en novembre 2026.
- `commands/move.js` : « Fallback for servers without the MOVE extension (RFC 6851): emulate MOVE using COPY + flag as \Deleted + EXPUNGE ». La source reste intacte si la copie échoue. Le COPYUID est lu dans la réponse untagged ou taggée.
- `commands/expunge.js` : « With UIDPLUS (RFC 4315): "UID EXPUNGE <uids>" removes only the specified UIDs ». Sans UIDPLUS, il signale un échec plutôt que de purger des messages sans rapport.
- `tools.js` `encodePath` : encodage `utf-7-imap` (iconv-lite), sauf si `UTF8=ACCEPT` est activé ou en IMAP4rev2.
- `tools.js` `canUseFlag` : `!permanentFlags || has('\\*') || has(flag)`. `commands/store.js` **saute** les flags non autorisés. Il faut donc vérifier `mailbox.permanentFlags` avant de compter sur un keyword.
- `commands/authenticate.js` : il utilise OAUTHBEARER si `AUTH=OAUTHBEARER` est annoncé, sinon XOAUTH2.
- `commands/store.js` : `useLabels` → `X-GM-LABELS`, à condition que `X-GM-EXT-1` soit annoncé.
- `commands/fetch.js` : `X-GM-LABELS`, `X-GM-MSGID` et `X-GM-THRID` (OBJECTID RFC 8474 en priorité).
- `commands/select.js` : `uidValidity`, `permanentFlags` et `highestModseq` (CONDSTORE/QRESYNC).
- Licence MIT (`package.json`, `LICENSE.txt` © Postal Systems OÜ).

**webklex/php-imap** : [Packagist](https://packagist.org/packages/webklex/php-imap), [dépôt](https://github.com/Webklex/php-imap). Code vérifié au tag 6.2.0.
- Maintenance : la dernière release date du 2025-04-25, le dernier commit du 2025-05-07, et il reste 156 issues ouvertes. Le projet **stagne**.
- `ImapProtocol.php` l. 565 : `AUTHENTICATE XOAUTH2`.
- `moveMessage` (l. 1143) : « RFC4315 fallback to COPY, STORE and EXPUNGE ». Le repli appelle `$this->expunge()`, un **EXPUNGE global** et non un UID EXPUNGE.
- `Client::createFolder($path, $expunge = true, …)` : encode en UTF7-IMAP puis **expunge par défaut** le dossier courant.
- `Message::setFlag` construit `"\\" . $flag`, donc tout flag reçoit un `\`. Un keyword personnalisé devient un faux flag système, que le serveur rejettera.
- Dépendances lourdes : `nesbot/carbon`, `symfony/http-foundation`, `illuminate/pagination`.

**directorytree/imapengine** (PHP, candidat ajouté) : [Packagist](https://packagist.org/packages/directorytree/imapengine), [dépôt](https://github.com/DirectoryTree/ImapEngine). Code vérifié au tag v1.27.1. PHP ^8.1, sans ext-imap.
- `Message::move()` : MOVE si la capability est là ; sinon, si UIDPLUS est présent, `copy()` + `delete()` ; sinon `ImapCapabilityException`. L'expunge du repli est optionnel et global (`Folder::expunge`).
- `Message::copy()` exige UIDPLUS.
- `ImapConnection.php` : `AUTHENTICATE XOAUTH2`.
- `FolderRepository::create` : `Str::toImapUtf7`.
- `flag()` passe la chaîne telle quelle à `STORE`.
- Le query builder propose `keyword()` et `unkeyword()`.
- Pas de support X-GM trouvé dans `src/`.

**ddeboer/imap** : [Packagist](https://packagist.org/packages/ddeboer/imap), [README](https://github.com/ddeboer/imap).
- Le README annonce : « requires PHP >= 8.5 with IMAP […] extensions ». `composer.json` demande `ext-imap`.
- `ext-imap` « has been moved to the PECL repository and is no longer bundled with PHP as of PHP 8.4.0 » ([php.net](https://www.php.net/manual/en/imap.installation.php)). Le RFC de dégroupage dit : « c-client, is no longer updated ». Il ajoute que l'extension ne fonctionne plus avec G Suite « due to authentication changes », et recommande webklex/php-imap ([wiki PHP](https://wiki.php.net/rfc/unbundle_imap_pspell_oci8)).
- Le README ne documente aucune authentification OAuth. → **À écarter.**

## Particularités Gmail

1. **Les libellés sont des dossiers.** Gmail traite les libellés comme des dossiers IMAP (CREATE, RENAME et DELETE marchent dessus). Les libellés système sont préfixés `[Gmail]` ou `[GoogleMail]`. Les dossiers spéciaux (All Mail, Trash, Spam, Sent, Drafts, Starred, Important) sont annoncés en SPECIAL-USE ([RFC 6154](https://www.rfc-editor.org/rfc/rfc6154)) ([Gmail IMAP Extensions](https://developers.google.com/workspace/gmail/imap/imap-extensions)). Il faut les repérer par attribut (`\All`, `\Trash`…) et non par nom, car le nom est localisé et dépend du compte.
2. **Extensions `X-GM-EXT-1`** ([même source](https://developers.google.com/workspace/gmail/imap/imap-extensions)) :
   - `X-GM-LABELS` se lit en FETCH et se modifie en `STORE +X-GM-LABELS` ;
   - `X-GM-MSGID` est un identifiant stable d'un dossier à l'autre (64 bits, le même que dans l'API Gmail) ;
   - `X-GM-THRID` identifie le fil ;
   - `X-GM-RAW` permet la syntaxe de recherche Gmail.
   Pour la déduplication, `X-GM-MSGID` est plus fiable que (dossier, UID), puisqu'un même message apparaît dans plusieurs « dossiers ».
3. **Conséquence pour le tri.** « Déplacer » un message de INBOX vers `Factures` revient, côté Gmail, à retirer le libellé `\Inbox` et à ajouter `Factures`. Ajouter seulement le libellé (STORE +X-GM-LABELS, ou COPY) le laisse aussi dans la boîte de réception. Google ne documente pas formellement la sémantique précise de MOVE sur Gmail : **à valider par un test sur un compte réel.** Après un EXPUNGE depuis le dernier dossier visible, ce qui arrive dépend des réglages de l'utilisateur : `autoExpunge`, et `expungeBehavior` = `archive` | `trash` | `deleteForever` ([ImapSettings](https://developers.google.com/workspace/gmail/api/reference/rest/v1/ImapSettings)). Les messages supprimés d'un dossier IMAP restent dans « All Mail » ([aide Gmail](https://support.google.com/mail/answer/78892)).
4. **Mots-clés.** Google ne documente pas les keywords IMAP personnalisés. Sur Gmail, le mécanisme natif est le libellé. Il faut lire PERMANENTFLAGS à l'exécution avant d'utiliser un keyword.
5. **OAuth2.** Le scope IMAP est `https://mail.google.com/` ([XOAUTH2](https://developers.google.com/workspace/gmail/imap/xoauth2-protocol)). En cas d'échec, le serveur renvoie un challenge JSON base64, auquel le client doit répondre par une réponse vide. Ce scope est classé **restricted** : il exige une vérification, et une évaluation de sécurité si des données sont stockées ou transmises sur un serveur ([scopes Gmail](https://developers.google.com/workspace/gmail/api/auth/scopes)). Une app en statut « Testing » avec user type External reçoit un **refresh token valable 7 jours** ; de plus, un changement de mot de passe invalide les tokens qui portent des scopes Gmail ([OAuth2 Google](https://developers.google.com/identity/protocols/oauth2)). Pour un outil auto-hébergé, chaque utilisateur créera probablement son propre projet Google Cloud. À trancher dans un ticket dédié : publier l'app « In production » non vérifiée pour un usage personnel, ou utiliser un mot de passe d'application.
6. **Mots de passe.** Google Workspace ne prend plus en charge les « less secure apps » (identifiant + mot de passe) depuis le 1er mai 2025 ; la voie recommandée est OAuth. Les mots de passe d'application restent mentionnés comme alternative ([aide Workspace](https://support.google.com/a/answer/6260879), [transition vers OAuth](https://knowledge.workspace.google.com/admin/sync/transition-from-less-secure-apps-to-oauth)).
7. **Quotas.** 2 500 Mo/jour en téléchargement IMAP et 500 Mo/jour en envoi ([limites de bande passante](https://knowledge.workspace.google.com/admin/gmail/gmail-bandwidth-limits)). Un import initial d'une grosse boîte doit donc se limiter aux en-têtes, ou être étalé.
8. Google recommande d'envoyer la commande `ID` ([IMAP Extensions](https://developers.google.com/workspace/gmail/imap/imap-extensions)).

## Particularités Microsoft (Microsoft 365 / Exchange Online, Outlook.com)

1. **La basic auth est morte.** « Basic authentication is now disabled in all tenants […] no one (you or Microsoft support) can re-enable » ; cela concerne POP et IMAP, et la fin de la basic auth bloque aussi les mots de passe d'application ([Microsoft Learn](https://learn.microsoft.com/en-us/exchange/clients-and-mobile-in-exchange-online/deprecation-of-basic-authentication-exchange-online)). Pour les comptes personnels Outlook.com, la basic auth est coupée depuis le 16 septembre 2024 ([support Microsoft](https://support.microsoft.com/en-us/topic/c5d65390-9676-4763-b41f-d7986499a90d)). → **OAuth2 obligatoire.**
2. **OAuth2 IMAP** ([Microsoft Learn](https://learn.microsoft.com/en-us/exchange/client-developer/legacy-protocols/how-to-authenticate-an-imap-pop-smtp-application-by-using-oauth)) :
   - c'est disponible pour Microsoft 365 et Outlook.com ;
   - délégué : scope `https://outlook.office.com/IMAP.AccessAsUser.All` + `offline_access` (refresh token), flux authorization code ou **device code** (pratique en Docker sans redirect URI public) ;
   - application (client credentials) : permission `IMAP.AccessAsApp`, consentement admin, `New-ServicePrincipal` + `Add-MailboxPermission`, scope `https://outlook.office365.com/.default` ;
   - boîte partagée : token d'un utilisateur, avec `user=` égal à l'adresse de la boîte partagée ;
   - trame XOAUTH2 identique à celle de Google.
3. **Pas de mots-clés personnalisés.** « Microsoft Exchange does not support client-defined keywords » (Exchange 2007 à Subscription Edition). Seul `$MDNSent` est défini par le serveur ([MS-STANXIMAP §2.3.2](https://learn.microsoft.com/en-us/openspecs/exchange_standards/ms-stanximap/a8c49281-d59a-4cb9-9b90-e091c1bc24d9)). Le document vise Exchange Server, mais Exchange Online a très probablement le même comportement : **à confirmer en lisant PERMANENTFLAGS sur un compte M365.** Conséquence : la « pose de mots-clés » doit avoir un repli. On peut garder un état local (UID/UIDVALIDITY ou Message-ID en base), utiliser un dossier, ou passer par les catégories Microsoft Graph, ce qui sort du périmètre IMAP.
4. Exchange envoie UIDVALIDITY dans la réponse SELECT, comme l'exige la RFC ([MS-STANOIMAP §6.3.1](https://learn.microsoft.com/en-us/openspecs/exchange_standards/ms-stanoimap/57f3d32b-df24-4253-aa24-215991e8bf52)). La présence de MOVE et d'UIDPLUS sur Exchange Online n'a pas été vérifiée dans une source Microsoft : il faut la lire dans `CAPABILITY` à l'exécution. Les trois bibliothèques recommandées le font déjà.
5. Microsoft conseille de s'éloigner de POP/IMAP au profit de Graph (même page sur la dépréciation). IMAP reste pris en charge, mais c'est un signal à garder en tête.

## Recommandation par écosystème

| Écosystème | Choix | Pourquoi | À coder soi-même |
|---|---|---|---|
| **Node/TypeScript** | **imapflow** | Le seul qui fait nativement MOVE avec repli sûr (UID EXPUNGE), COPYUID, UTF-7, PERMANENTFLAGS, OAUTHBEARER/XOAUTH2 et X-GM-LABELS. Très actif, MIT. | Refresh OAuth (Google/MSAL), puis passage de `accessToken`. Traiter le cas où un keyword est silencieusement ignoré (vérifier `permanentFlags`). |
| **Python** | **imapclient** | Mature, BSD, actif, helpers Gmail, OAuth2/OAUTHBEARER, `uid_expunge`. Synchrone : un thread ou process par compte. | Repli MOVE : `copy` + `add_flags([b'\\Deleted'])` + `uid_expunge` si UIDPLUS, sinon refuser. Lecture de COPYUID. Gestion d'un SELECT sans UIDVALIDITY. |
| Python (alt.) | imap-tools | API très confortable. | Éviter `flag()` (expunge implicite) et toujours passer `uid_expunge=True`. |
| Python (async) | aioimaplib | Seulement si l'architecture exige asyncio. | Presque tout : parsing, UTF-7, repli MOVE. Valider la GPL-3.0. |
| **PHP/Laravel** | **directorytree/imapengine** | Pur PHP, actif (release du 2026-12-04), XOAUTH2, MOVE/UIDPLUS, UTF-7, keywords bruts. | Gestion des libellés Gmail (X-GM-LABELS absent) ; remplacer l'expunge global du repli par un UID EXPUNGE. |
| PHP (alt.) | webklex/php-imap | Le plus connu, mais stagne depuis 2025. | Contourner `setFlag` (préfixe `\`), `createFolder` (expunge par défaut) et le repli MOVE (EXPUNGE global). |
| PHP | ~~ddeboer/imap~~ | ext-imap / c-client abandonné, pas d'OAuth2. | — |

**Pour le choix de stack :** côté IMAP, l'écosystème Node est en avance (imapflow). Python est un bon second choix, au prix d'une petite couche maison. PHP est viable avec ImapEngine, mais c'est la base la plus jeune et elle n'a pas de support Gmail natif.

## Questions ouvertes (à vérifier par test réel)

- Sémantique exacte d'`UID MOVE` sur Gmail depuis INBOX : retrait de `\Inbox` seul ? Et depuis « All Mail » ?
- Exchange Online : PERMANENTFLAGS réel (présence ou non de `\*`), et présence de MOVE et UIDPLUS dans CAPABILITY.
- Gmail : `\*` dans PERMANENTFLAGS, et persistance des keywords personnalisés.
- Stratégie OAuth Google pour un outil auto-hébergé : app non vérifiée « In production » vs mot de passe d'application. À traiter dans un ticket dédié.
