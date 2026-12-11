# Installer mail-sorter

mail-sorter existe sous deux formes, issues du même code : une **image Docker** (serveur ou machine locale)
et une **application installable** (macOS, Windows, Linux). Tout se règle ensuite dans l'interface : aucune
variable d'environnement à prévoir.

Les livrables sont publiés dans les Releases du dépôt GitHub : paquets d'installation, `compose.yml`,
`compose.caddy.yml`, `Caddyfile` et `SHA256SUMS.txt`. L'image Docker est sur GHCR
(`ghcr.io/<propriétaire>/mail-sorter`), étiquetée `x.y.z`, `x.y`, `x` et `latest`.

Vérifier un téléchargement : `sha256sum -c SHA256SUMS.txt --ignore-missing` (macOS : `shasum -a 256 -c …`).
Chaque paquet et l'image ont aussi une attestation de provenance : `gh attestation verify <fichier> --repo
<propriétaire>/mail-sorter`.

## Docker

```bash
curl -LO https://github.com/<propriétaire>/mail-sorter/releases/latest/download/compose.yml
docker compose up -d
docker compose logs mail-sorter   # affiche le code de configuration du premier lancement
```

Ouvrez <http://127.0.0.1:4810>, saisissez le code de configuration et choisissez le mot de passe
administrateur. L'assistant « Premiers pas » guide ensuite jusqu'à une première Boîte triée en Mode
simulation.

- Le port est publié sur `127.0.0.1` seulement : l'interface n'est joignable que depuis la machine. Pour un
  accès distant, passez par un reverse proxy HTTPS (ci-dessous).
- Les données (base, clé maîtresse, copies de sécurité d'avant mise à jour) vivent dans le volume nommé
  `mail-sorter-data`. Le serveur tourne sans privilège (UID 10001) : un dossier monté à la place du volume
  doit appartenir à cet UID.
- La sonde de santé (`mail-sorter healthcheck`) permet à Docker de savoir que le serveur répond.
- `docker compose down` laisse 20 s au serveur pour finir un Passage et fermer la base proprement.

**Mettre à jour** : `docker compose pull && docker compose up -d`. La base est copiée avant chaque migration.
Pour revenir en arrière : remettre l'ancienne étiquette d'image, puis
`docker compose run --rm --entrypoint mail-sorter mail-sorter restore-before-upgrade --data-dir /data`.

## Accès distant : reverse proxy

### Caddy (HTTPS automatique)

```bash
curl -LO https://github.com/<propriétaire>/mail-sorter/releases/latest/download/compose.caddy.yml
mkdir -p deploy && curl -L -o deploy/Caddyfile https://github.com/<propriétaire>/mail-sorter/releases/latest/download/Caddyfile
MAIL_SORTER_DOMAIN=mail.exemple.fr docker compose -f compose.caddy.yml up -d
```

Le nom de domaine doit pointer vers la machine, et les ports 80 et 443 doivent être ouverts. Ensuite, dans
mail-sorter : **Sécurité > Reverse proxy > « Faire confiance aux en-têtes X-Forwarded-* »**. Sans ce réglage,
mail-sorter ignore ces en-têtes : ni l'adresse IP (limitation des tentatives) ni HTTPS (cookie `Secure`) ne
seraient reconnus.

### Traefik

Pour un Traefik déjà en place, sur un réseau partagé `traefik` :

```yaml
services:
  mail-sorter:
    image: ghcr.io/<propriétaire>/mail-sorter:latest
    restart: unless-stopped
    volumes:
      - mail-sorter-data:/data
    networks: [traefik]
    labels:
      - traefik.enable=true
      - traefik.http.routers.mail-sorter.rule=Host(`mail.exemple.fr`)
      - traefik.http.routers.mail-sorter.entrypoints=websecure
      - traefik.http.routers.mail-sorter.tls.certresolver=letsencrypt
      - traefik.http.services.mail-sorter.loadbalancer.server.port=4810
networks:
  traefik:
    external: true
volumes:
  mail-sorter-data:
```

Puis le même réglage « Faire confiance aux en-têtes X-Forwarded-* ».

## Application installable

| OS | Fichier |
|---|---|
| macOS (Apple Silicon / Intel) | `mail-sorter_<version>_aarch64.dmg` / `…_x64.dmg` |
| Windows (x64 / arm64) | `mail-sorter_<version>_x64-setup.exe` / `…_arm64-setup.exe` |
| Linux x64 | `.AppImage` ou `.deb` (`amd64`) |
| Linux arm64 | `.deb` (`arm64`) uniquement, sans mise à jour automatique |

L'app lance son serveur local et l'affiche dans sa fenêtre : pas de compte ni de mot de passe, c'est votre
session du système qui protège l'accès. Fermer la fenêtre laisse l'app trier en arrière-plan, depuis la barre
de menus ou la zone de notification. Détails : [App installée](app-installee.md).

Les paquets ne sont pas encore signés par un certificat d'éditeur. Le système avertit donc à la première
ouverture :

- **macOS** : le message « mail-sorter ne peut pas être ouvert » apparaît. Ouvrez **Réglages Système >
  Confidentialité et sécurité**, puis cliquez sur **« Ouvrir quand même »** en face de mail-sorter et confirmez.
  Une seule fois par version. Après une mise à jour, macOS demande aussi l'accès au trousseau : choisissez
  **« Toujours autoriser »**.
- **Windows** : SmartScreen affiche « Windows a protégé votre ordinateur ». Cliquez sur **« Informations
  complémentaires »**, puis sur **« Exécuter quand même »**.
- **Linux** : AppImage : `chmod +x mail-sorter_*.AppImage` puis lancez-le. Debian/Ubuntu :
  `sudo apt install ./mail-sorter_*.deb`. Sans Secret Service (trousseau), la clé maîtresse reste dans un fichier
  du dossier de données, avec un avertissement dans les journaux.

## Mot de passe administrateur oublié (Docker)

```bash
docker compose exec mail-sorter mail-sorter reset-admin --data-dir /data
```

La commande réinitialise le mot de passe et la double authentification, puis affiche un nouveau code de
configuration. Boîtes, Fournisseurs, Profils et journal sont conservés.

## Sauvegarde

- **Sauvegarde complète** (recommandé) : Réglages > Sauvegarde complète. Le fichier `.msbackup` contient
  toute l'installation, secrets compris, chiffrée par la phrase de passe choisie. Il se restaure dans Réglages,
  ou dès l'écran de premier lancement d'une installation vierge. C'est aussi le moyen de passer de Docker à
  l'app installée, et inversement.
- **Copie du volume** (Docker) : copier tout le volume, `master.key` compris. Une base copiée sans sa clé ne
  permet pas de relire les mots de passe et les clés d'API, qu'il faudra ressaisir.

## Journaux

Texte lisible par défaut, ou JSON avec `--log-format json` (pour un collecteur de journaux). Exemple dans
`compose.yml` : `command: ["--log-format", "json"]`. Le niveau se règle dans Réglages. Les journaux ne
contiennent jamais de secret ni de contenu d'email.
