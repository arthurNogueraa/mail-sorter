# 02: Base SQLite et migrations sûres

**What to build:** L'application persiste ses données dans un fichier SQLite du répertoire de données. Une mise à jour applique ses migrations au démarrage sans risque de perte : copie préalable de la base, migration transactionnelle, restauration automatique en cas d'échec. Référence : PRD §3.8, ticket de carte « Mises à jour, migrations et déploiement ».

**Blocked by:** 01 « Squelette du monorepo et binaire unique »

**Status:** done

- [x] Au démarrage, une base absente est créée et les migrations Drizzle sont appliquées
- [x] Avant toute migration, la base est copiée (`mail-sorter.<version>.sqlite`) ; seules les 3 copies les plus récentes sont gardées
- [x] Une migration qui échoue restaure la copie et le binaire s'arrête avec un message explicite
- [x] Un binaire plus ancien refuse une base d'un schéma plus récent, avec un message clair
- [x] La commande `restore-before-upgrade --data-dir …` restaure la dernière copie pré-migration
- [x] Tests couvrant migration réussie, migration en échec et refus de base plus récente

## Comments

2026-12-11 : implémenté en TDD sur 3 seams validés : ouverture de la base, restauration, binaire de bout en bout.
- **Migrateur maison** (choix validé) : SQL généré par Drizzle Kit (`bun run db:generate`, avec `npm_config_name=<nom>` pour nommer la migration), embarqué dans le binaire par import texte. Le fichier `src/db/migrations/index.ts` est généré.
- **Comportement** :
  - table `_migrations` pour les migrations appliquées, `_app_meta` pour la version de l'app ;
  - copie `VACUUM INTO` vers `backups/mail-sorter.<ancienne-version>.<horodatage>.sqlite` avant toute migration d'une base existante, 3 copies gardées ;
  - toutes les migrations en attente passent dans **une seule transaction** ; en cas d'échec, rollback puis recopie de la sauvegarde, avec un message qui nomme la migration fautive ;
  - un id de migration inconnu du binaire → refus (`newer-schema`) avec les deux versions et la commande de restauration.
- **`restore-before-upgrade`** : remet la copie la plus récente, conserve la base remplacée sous `backups/remplacee.<horodatage>.sqlite`, puis retire la copie utilisée.
- **Nouvelle option `--check-only`** : ouvre et migre la base puis s'arrête. Elle sert aux tests et à l'exploitation.
- **Premier schéma** : table `settings` (clé / valeur), pour les réglages faits dans l'app.
- **Vérifications** : 25 tests verts. Les e2e vérifient la base créée et migrée par le binaire, le refus d'une base plus récente et la restauration sans copie. Biome et `tsc` OK. `verify-docker.sh` vérifie aussi la présence de la base dans le volume `/data`.
- **Couvert seulement par les tests unitaires** : le succès de `restore-before-upgrade` et l'échec de migration dans le binaire réel, car il faudrait deux versions du binaire.
