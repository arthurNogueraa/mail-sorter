# 08: Premier lancement

**What to build:** Le premier lancement part de ce que l'utilisateur connaît (son adresse email), propose un modèle par défaut, montre un aperçu du tri sur ses derniers emails en simulation, puis active.

**Blocked by:** 06 « Boîtes », 07 « Réglages »

**Status:** done

- [x] Création du compte simplifiée
- [x] Assistant dans l'ordre Boîte → modèle → règles → aperçu → activation
- [x] Aperçu en simulation avant toute action réelle

## Comments

- Étapes (serveur, `ONBOARDING_STEPS`) : Compte, **Boîte**, **Modèle de langage**, **Règles de tri**, **Aperçu et activation**. L'avancement reste déduit des données ; seuls « sauter » et « fermer » sont mémorisés.
- **Aperçu** : `POST /api/mailboxes/:id/preview { profileId, limit }` (au plus 20) classe les derniers emails du premier Dossier surveillé avec le Profil choisi, **sans déplacer ni enregistrer de décision** (lecture IMAP en lecture seule). Les appels au modèle ont bien lieu et sont comptés dans les coûts : l'interface le dit. `PreviewService` à part, testé contre GreenMail (nouveaux comptes de test `peggy` et `rupert`).
- Interface : étapes en colonne (pastille ✓ ou numéro, étape courante surlignée) à côté de l'étape en cours ; une introduction en langage courant par étape ; modèles de règles en cartes ; aperçu en liste (sujet, expéditeur, destination ou « À vérifier », justification) ; activation toujours en Mode simulation ; écran final qui mène à l'Activité.
- Création du compte : texte qui explique où trouver le code de configuration (terminal ou `docker compose logs`).
- Glossaire : terme **Aperçu** ajouté.
