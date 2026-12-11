# 21: Sauvegarde complète

**What to build:** Toute l'installation tient dans un seul fichier chiffré, pour restaurer ou migrer entre Docker et l'app installée. Référence : PRD §3.6.

**Blocked by:** 03 « Secrets chiffrés et clé maîtresse », 06 « UI de base et accès Docker »

**Status:** ready-for-agent

- [ ] Export d'un fichier unique (base et secrets) chiffré par une phrase de passe choisie
- [ ] Restauration avec re-chiffrement des secrets par la clé locale
- [ ] Une sauvegarde plus ancienne est restaurée puis migrée ; une plus récente est refusée
- [ ] Rotation de la clé maîtresse accessible depuis les réglages
- [ ] Test aller-retour sauvegarde → restauration sur une installation vierge
