# 20: Export et import des Profils

**What to build:** Un Profil se partage sous forme de fichier YAML et s'importe dans une autre installation. Référence : PRD §3.2, ticket de carte « Format d'export et d'import des Profils de décision ».

**Blocked by:** 10 « Éditeur de Profils »

**Status:** done

- [x] Export d'une Version (courante ou historique) en YAML avec `formatVersion` ; JSON Schema publié dans le dépôt
- [x] Jamais de secret ; Fournisseur référencé par nom et type
- [x] Exemples épinglés exclus par défaut, inclus sur demande avec avertissement et masquage
- [x] Écran d'import : résumé, association à un Fournisseur local (présélection), vérification du modèle, choix « nouvelle Version » ou « nouveau Profil » en cas de conflit
- [x] Formats plus anciens migrés ; format plus récent refusé avec message clair ; JSON accepté
- [x] Test aller-retour export → import identique

## Comments

- Le format est défini **une seule fois** dans `core` (`profileExportSchema`, zod). Le JSON Schema publié (`docs/schemas/profile-export.v1.schema.json`) en est généré (`bun run packages/core/scripts-write-schemas.ts`), et un test échoue s'il n'est plus à jour.
- YAML lu et écrit avec `Bun.YAML` (intégré à Bun), sans dépendance de plus. Le décodage YAML accepte aussi le JSON (le JSON est un sous-ensemble du YAML). Un commentaire d'en-tête rappelle l'absence de secret et le chemin du schéma.
- Le fichier contient : `formatVersion`, `kind: mail-sorter-profile`, nom, numéro de la Version d'origine, date d'export, Fournisseur `{ name, type }` (et celui du repli), modèle, tout le reste du contenu tel quel (identifiants de Catégories conservés), et `pinnedExamples: { count }`. **Aucun identifiant local** (`providerId`) ni secret.
- Exemples épinglés : le mécanisme est prêt (`items` inclus sur demande, masqués si le Profil masque, avec un avertissement dans l'UI). Les exemples eux-mêmes arrivent avec les Jeux de données (tickets 22 et 24). D'ici là, le nombre vaut 0.
- Migrations : chaîne `PROFILE_FORMAT_MIGRATIONS[n]` (format n → n+1), appliquée pas à pas. Une migration qui ne fait pas progresser le format est refusée. Un format plus récent est refusé avec « mettez l'application à jour ». Le mécanisme est testé avec une migration fictive de 0 vers 1, car il n'existe qu'un format.
- Import : un aperçu d'abord (résumé, chemins des Catégories, Fournisseurs locaux présélectionnés par nom puis par type, conflit de nom), puis l'import passe par les **mêmes contrôles** qu'une saisie : forme, règles, modèle choisissable chez le Fournisseur associé (sinon 422). En cas de conflit, on ajoute une nouvelle Version (choix par défaut) ou on importe comme nouveau Profil « … (importé) ». Rien n'est écrasé.
- Tests : `profile-export.test.ts` (core : contenu, aller-retour identique, exemples, refus, migration, schéma publié à jour), `profile-transfer.test.ts` (API : téléchargement, Version historique, aperçu, aller-retour, nouvelle Version, JSON, refus, présélection par type), parcours Playwright `export-import.pw.ts`.
