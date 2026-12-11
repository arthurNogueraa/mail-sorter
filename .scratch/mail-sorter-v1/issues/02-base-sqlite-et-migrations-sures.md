# 02: Base SQLite et migrations sûres

**What to build:** L'application persiste ses données dans un fichier SQLite du répertoire de données. Une mise à jour applique ses migrations au démarrage sans risque de perte : copie préalable de la base, migration transactionnelle, restauration automatique en cas d'échec. Référence : PRD §3.8, ticket de carte « Mises à jour, migrations et déploiement ».

**Blocked by:** 01 « Squelette du monorepo et binaire unique »

**Status:** ready-for-agent

- [ ] Au démarrage, une base absente est créée et les migrations Drizzle sont appliquées
- [ ] Avant toute migration, la base est copiée (`mail-sorter.<version>.sqlite`) ; seules les 3 copies les plus récentes sont gardées
- [ ] Une migration qui échoue restaure la copie et le binaire s'arrête avec un message explicite
- [ ] Un binaire plus ancien refuse une base d'un schéma plus récent, avec un message clair
- [ ] La commande `restore-before-upgrade --data-dir …` restaure la dernière copie pré-migration
- [ ] Tests couvrant migration réussie, migration en échec et refus de base plus récente
