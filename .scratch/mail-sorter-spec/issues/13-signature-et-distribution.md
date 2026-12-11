# Signature et distribution des applications installables

Type: grilling
Status: resolved
Blocked by: —

## Question

Signe-t-on les applications installables, et qui les distribue ? À trancher : prendre l'Apple Developer Program (99 $/an) pour signer et notariser le `.dmg`, ou distribuer non signé avec une procédure « Ouvrir quand même » ; sous Windows, signature via Azure Artifact Signing (selon le pays et le statut, particulier ou organisation) ou acceptation de l'avertissement SmartScreen ; canal de distribution (GitHub Releases, site) ; mise à jour automatique ou non (elle exige une app signée sur macOS). Faits de départ : [Packaging en applications installables](10-packaging-applications-installables.md).

## Answer

Décidé avec l'utilisateur le 2026-12-11.

- **Canal** : **dépôt GitHub public**, sous licence **AGPL-3.0**. Les binaires sont publiés dans **GitHub Releases** et l'image Docker sur **GitHub Container Registry**. La CI multi-OS est gratuite pour un dépôt public.
- **Livrables** : architectures **x64 et arm64 partout** (macOS Apple Silicon et Intel, Windows, Linux), image Docker **multi-arch**. Sous Linux : **AppImage** (mis à jour par Tauri) et **.deb** (mis à jour à la main).
- **macOS** : **non signé en v1**, avec une procédure « Ouvrir quand même » documentée. La CI prévoit déjà l'étape de signature et de notarisation, désactivée tant qu'aucun compte Apple Developer (99 $/an) n'existe.
- **Windows** : **non signé**, avec une procédure SmartScreen documentée (« Informations complémentaires → Exécuter quand même »). Ni certificat OV, ni Artifact Signing.
- **Mises à jour** :
  - app installée : **updater Tauri**, qui vérifie GitHub Releases et propose la mise à jour. Les paquets sont signés par une clé Tauri propre au projet, indépendante d'Apple et de Microsoft ;
  - Docker : l'UI signale qu'une nouvelle version existe, et l'admin tire la nouvelle image lui-même.
