# 16: Rattrapage de l'historique

**What to build:** L'administrateur peut faire traiter les emails antérieurs à l'activation d'une Boîte, sur une période choisie, sans surcharger le serveur ni bloquer les Passages planifiés. Référence : PRD §3.1, ticket de carte « Limites de débit IMAP et gros Rattrapages ».

**Blocked by:** 15 « Erreurs et surcharge »

**Status:** done

- [x] Choix d'une période et estimation du nombre d'emails et du coût avant lancement ; Mode simulation conseillé
- [x] Traitement par lots de 50 (réglable) avec 30 s de pause ; les Passages planifiés s'intercalent en priorité
- [x] Progression persistée : un Rattrapage interrompu reprend où il s'était arrêté
- [x] Pause, reprise et annulation depuis l'UI, avec barre de progression
- [x] Tests de reprise après arrêt

## Comments

- La liste des emails est **figée au lancement** : `SEARCH SINCE` (date de réception, fiable partout) dans chaque Dossier surveillé, limitée aux UID inférieurs au point de départ de l'activation. Les emails arrivés ensuite restent l'affaire des Passages. Traitement du plus récent au plus ancien, pour que l'historique le plus utile soit trié en premier.
- La position est enregistrée **après chaque email**. Un arrêt (redémarrage, veille, mise à jour) ne fait perdre au plus que l'email en cours, et le registre « déjà traité » empêche tout doublon.
- Chaque lot est une tâche `backfill` de la file de la Boîte, donc une seule connexion IMAP. Le planificateur met en file les Passages planifiés avant les lots. Un lot encore en file cède sa place à un Passage planifié qui arrive.
- Pause et annulation sont prises en compte **entre deux emails**, sans attendre la fin du lot. Une erreur passagère arrête le lot sans consommer l'email : on retombe sur l'attente croissante du ticket 15.
- L'estimation donne le nombre d'emails et un nombre approximatif de **jetons** (≈ 4 caractères par jeton : message système + corps tronqué). Le **coût en euros** sera ajouté avec le ticket 17 (tarifs des modèles).
- Taille de lot réglable (1 à 500, 50 par défaut) dans l'UI. La pause entre lots (30 s) est réglable par l'API seulement, pour garder une interface simple.
- Mode simulation : conseillé par un avertissement quand la Boîte ne l'est pas, sans être imposé.
- Tests : `backfill.test.ts` (GreenMail avec dates internes : estimation, lots et pause, seuls les emails antérieurs à l'activation, reprise après redémarrage, pause, reprise, annulation), priorité du Passage planifié dans `scheduler.test.ts`, parcours Playwright `rattrapage.pw.ts`.
