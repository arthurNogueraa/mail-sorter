# 16: Rattrapage de l'historique

**What to build:** L'administrateur peut faire traiter les emails antérieurs à l'activation d'une Boîte, sur une période choisie, sans surcharger le serveur ni bloquer les Passages planifiés. Référence : PRD §3.1, ticket de carte « Limites de débit IMAP et gros Rattrapages ».

**Blocked by:** 15 « Erreurs et surcharge »

**Status:** ready-for-agent

- [ ] Choix d'une période et estimation du nombre d'emails et du coût avant lancement ; Mode simulation conseillé
- [ ] Traitement par lots de 50 (réglable) avec 30 s de pause ; les Passages planifiés s'intercalent en priorité
- [ ] Progression persistée : un Rattrapage interrompu reprend où il s'était arrêté
- [ ] Pause, reprise et annulation depuis l'UI, avec barre de progression
- [ ] Tests de reprise après arrêt
