# 11: Passage en Mode simulation et journal

**What to build:** Un Passage lancé à la main sur une Boîte lit les nouveaux emails de ses Dossiers surveillés, les fait classer par le Profil actif et journalise chaque décision sans rien déplacer. Référence : PRD §3.1, ticket de carte « Cycle de traitement d'une Boîte ».

**Blocked by:** 05 « Boîtes IMAP », 09 « Stratégie de rangement : calculer l'Action »

**Status:** ready-for-agent

- [ ] L'activation fixe un point de départ : seuls les emails arrivés ensuite sont candidats
- [ ] Les nouveaux emails sont repérés par UID et leur enveloppe lue par FETCH (pas de `SEARCH HEADER Message-ID`)
- [ ] Registre local (Message-ID, empreinte, UID/UIDVALIDITY) : un email n'est jamais retraité
- [ ] Plafond par Passage (50 par défaut) respecté ; le reste attend le Passage suivant
- [ ] Chaque décision est journalisée : Catégories, scores, justification, Action prévue, Version de Profil, durée
- [ ] Tests contre le serveur IMAP de test
