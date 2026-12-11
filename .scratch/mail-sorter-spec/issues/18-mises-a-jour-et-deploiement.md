# Mises à jour, migrations et déploiement

Type: grilling
Status: resolved
Blocked by: —

## Question

Comment se passe une mise à jour de l'app sans perdre de données ? À trancher : migrations du schéma SQLite (Drizzle) appliquées au démarrage, avec ou sans copie de sécurité automatique de la base avant migration ; retour à une version antérieure (interdit, ou possible grâce à cette copie) ; compatibilité d'une Sauvegarde complète entre versions (même règle que le `formatVersion` des Profils ?) ; contenu de l'exemple `docker compose` fourni (volume, port, reverse proxy, politique de redémarrage) ; valeurs par défaut propres à Docker et à l'app installée (adresse d'écoute, parallélisme, plafond par Passage). Contexte : [Signature et distribution](13-signature-et-distribution.md), [Stockage des secrets](08-secrets-et-identifiants.md), [Format d'export des Profils](16-format-export-profils.md).

## Answer

Décidé avec l'utilisateur le 2026-12-11.

- **Migrations** : elles sont appliquées **au démarrage**. Si une migration est nécessaire, le binaire **copie d'abord la base** (`mail-sorter.<ancienne-version>.sqlite`, 3 copies conservées), puis migre **dans une transaction**. En cas d'échec, il restaure la copie et refuse de démarrer avec un message clair.
- **Retour à une version antérieure** : pas de migrations descendantes. Un binaire plus ancien **refuse une base plus récente**, avec un message clair. Pour revenir en arrière, la commande `mail-sorter restore-before-upgrade --data-dir …` restaure la copie faite avant la migration.
- **Sauvegarde complète** : elle porte un `formatVersion` et la version du schéma. Une sauvegarde **plus ancienne** est restaurée puis migrée. Une **plus récente** est refusée avec le message « mettez l'app à jour ». C'est la même règle que pour les Profils.
- **Valeurs par défaut** (toutes réglables dans l'UI, sauf l'adresse d'écoute, qui passe par l'argument `--host`) :
  - Docker : écoute `0.0.0.0:4810`, 3 Boîtes en parallèle, 50 emails par Passage ;
  - app installée : `127.0.0.1` sur un port libre, 2 Boîtes en parallèle, 50 emails par Passage.
- **Exemples `docker compose` fournis** :
  - `compose.yml`, minimal : image GHCR, volume nommé sur `/data`, port `127.0.0.1:4810:4810`, `restart: unless-stopped`, healthcheck sur `/api/health` ;
  - `compose.caddy.yml` : le même, derrière Caddy, avec HTTPS automatique.

  Traefik est seulement documenté, sans fichier dédié.
- **Tags d'image** : SemVer (`1.4.2`, `1.4`, `1`) et `latest`. La doc conseille d'épingler la version majeure (`…/mail-sorter:1`).
