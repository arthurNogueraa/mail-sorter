# 08: Profil de décision : classer un email

**What to build:** Un Profil de décision versionné peut classer un email : l'app construit le prompt à partir de l'arbre de Catégories et des réglages d'entrée, appelle le Fournisseur et renvoie un score par Catégorie et une justification validés. Démontrable par une commande CLI de développement sur un `.eml`. Référence : PRD §3.2, ticket de carte « Contenu d'un Profil de décision ».

**Blocked by:** 04 « Fournisseurs LLM »

**Status:** done

- [x] Un Profil contient Fournisseur, modèle, modèle de repli, température, réglages d'entrée, consignes libres, arbre de Catégories (identifiants stables), seuils global et par Catégorie, option de masquage
- [x] Toute modification crée une Version immuable
- [x] Le modèle (et le modèle de repli) d'un Profil doit être `selectable` chez son Fournisseur (modèle de décision, ou « à tester » validé) ; sinon l'enregistrement est refusé avec un message clair
- [x] Le corps est converti en texte, nettoyé des citations et tronqué (2 000 caractères par défaut)
- [x] Le schéma de sortie est aplati (une propriété requise par Catégorie) ; la réponse est validée par zod et les scores bornés 0–1 côté client
- [x] Règles de l'arbre appliquées après la réponse : feuille visée, parent en repli, enfant prioritaire sur le parent
- [x] Le modèle de repli est utilisé si le premier échoue
- [x] Le masquage remplace adresses, téléphones, IBAN et numéros de carte avant l'appel
- [x] Tests avec un Fournisseur simulé, y compris réponse invalide

## Comments

2026-12-11 : implémenté en TDD sur 4 seams validés : logique pure (`core`), moteur de décision contre faux serveur, API des Profils, commande `classify`.
- **`core`** (sans HTTP) :
  - `prepareEmailInput` : champs cochés ; HTML converti en texte avec `html-to-text` ; signature `-- ` et citations retirées (`>`, « Le … a écrit : », « On … wrote: », « Message d'origine ») ; troncature avec `…`.
  - `maskSensitive` : IBAN, cartes de 13 à 19 chiffres, téléphones FR et internationaux, e-mails. Une même valeur reçoit le même jeton. **Choix à confirmer** : le domaine des e-mails est conservé (`[EMAIL_1]@acme.io`), car c'est un indice de classement utile.
  - `buildDecisionRequest` : prompt système en français (rôle, arbre « chemin. description », règles, consignes) et schéma aplati `{ scores: {<id>: number…}, justification }`, `additionalProperties: false`.
  - `interpretDecision` : validation zod stricte (Catégorie manquante ou inconnue, type invalide), scores ramenés entre 0 et 1, seuil global ou par Catégorie. **Une descendante retenue écarte tous ses ancêtres**, et l'ordre suit celui de l'arbre.
  - `parseProfileContent` : contrôle de forme (zod), puis règles : identifiants `[a-z0-9_]+` uniques, parents connus, seuils entre 0 et 1, température entre 0 et 2, corps d'au moins 100 caractères.
- **Moteur** (`decideEmail`) : OpenAI-compatible via `response_format` `json_schema` strict ; Anthropic via un **appel d'outil forcé** (`tool_choice: decision`). Il passe au modèle de repli (éventuellement chez un autre Fournisseur) en cas d'erreur ou de réponse non conforme, et l'historique des essais est renvoyé.
- **API** :
  - routes `POST/GET /api/profiles`, `GET/PUT /api/profiles/:id`, `GET …/versions`, `POST …/versions/:n/restore` ;
  - chaque modification de contenu crée une Version immuable (table `profile_versions`), un contenu identique n'en crée pas, et une restauration crée une nouvelle Version ;
  - un modèle principal ou de repli non choisissable est refusé en 422 (`ProviderService.isSelectable`).
- **CLI** : `mail-sorter classify --profile <id> --eml <fichier>`, avec `postal-mime` pour le MIME (quoted-printable, en-têtes encodés, HTML).
- **Bug corrigé en cours de route** : la fabrique de clients injectée dans `ProviderService` portait le même nom que la nouvelle méthode `clientFor(id)` et la masquait. Seul le test e2e sur le binaire l'a révélé.
- **Vérifications** : 146 `bun test`, 3 Playwright, Biome, `tsc` et Docker OK.
- **Hors ticket** : les Exemples épinglés (few-shot) dépendent des Jeux de données (ticket « Jeux de données et étiquetage »). La Stratégie de rangement est traitée au ticket 09.
