# 22: Jeux de données et étiquetage

**What to build:** L'administrateur constitue un Jeu de données et l'étiquette rapidement dans un tableur. Référence : PRD §3.4, ticket de carte « UX du Banc d'essai » (variante C du prototype).

**Blocked by:** 10 « Éditeur de Profils », 14 « Tableau de bord et journal des décisions »

**Status:** done

- [x] Import depuis une Boîte (dossier, période, plafond par expéditeur), une recherche dans une Boîte, le journal des décisions, ou des fichiers `.eml`/`.mbox`
- [x] Tableur : une ligne par email, colonnes groupées selon l'arbre de Catégories (ordre = priorité), cases à cocher, colonne « Action attendue » recalculée en direct
- [x] Pré-étiquetage optionnel par un Profil ; suggestions distinctes des étiquettes, comptées seulement une fois validées
- [x] Raccourcis clavier pour étiqueter
- [x] Épingler un email étiqueté comme Exemple épinglé d'un Profil
- [x] Depuis une Annulation, proposition d'ajout au Jeu de données avec les bonnes Catégories

## Comments

- Un Jeu de données a un **Profil de référence**. Les colonnes du tableur sont ses Catégories, parcourues dans l'ordre de l'arbre (parent puis enfants, ordre = priorité) et groupées par Catégorie de premier niveau. L'« Action attendue » est calculée côté serveur par la Stratégie de ce Profil (sans Dossier racine, qui dépend de la Boîte) et renvoyée à chaque coche : l'affichage reste en direct, et un seul code calcule l'Action.
- Chaque email est stocké en entier (`EmailMessage` en JSON, HTML au-delà de 200 000 caractères abandonné), pour rejouer des décisions sans le serveur IMAP (Comparaisons, ticket 23). Les doublons sont écartés par la même clé que le registre des Passages (Message-ID, sinon empreinte).
- Étiquettes : `null` = pas encore étiqueté, `[]` = « aucune Catégorie ne convient » (l'email doit rester en place), sinon la liste des identifiants. Une Catégorie inconnue du Profil de référence est refusée.
- Imports :
  - Fichiers `.eml` et `.mbox` (découpe mboxo/mboxrd dans `core`).
  - Boîte : dossier, période (`SEARCH SINCE/BEFORE`), plus récents d'abord, plafond par expéditeur et nombre maximal.
  - Recherche : `SEARCH` sur le sujet ou l'expéditeur, critères standard (`SEARCH HEADER` reste écarté).
  - Journal : l'email est relu là où il se trouve (dossier d'origine, destination, ou retour après Annulation), puis vérifié par sa clé.
  Tous les imports IMAP passent par la file de la Boîte.
- Annulation : l'UID de l'email revenu dans son dossier (COPYUID) est maintenant enregistré, ce qui permet de l'ajouter au Jeu de données avec les **bonnes Catégories** choisies par l'admin. Le formulaire apparaît dans le détail de la décision juste après l'Annulation.
- Pré-étiquetage : tâche de fond (4 emails à la fois, le limiteur du Fournisseur garde le dernier mot, budget vérifié au lancement, coûts imputés au Profil). Seuls les emails sans étiquette sont traités. Le résultat est une **suggestion**, affichée à part (case non cochée, fond distinct), qui ne compte qu'une fois validée. L'état est en mémoire, et relancer reprend où on en était.
- Raccourcis clavier : ↑ ↓ pour changer de ligne, 1 à 9 pour cocher la n-ième Catégorie, 0 pour « aucune », Entrée pour valider la suggestion, Suppr pour effacer.
- Exemples épinglés : épingler un email étiqueté crée une **nouvelle Version** du Profil qui contient une copie de l'exemple (expéditeur, sujet, date, corps nettoyé limité à 4 000 caractères, Catégories, identifiant d'origine). La Version reste ainsi autonome et exportable. Le prompt système les présente sous « Exemples déjà classés », masqués comme l'email si le Profil masque. Une Catégorie supprimée qui serait encore visée par un exemple est signalée à l'enregistrement. L'export (ticket 20) les inclut désormais sur demande.
- Tests : `mbox.test.ts`, `pinned-examples.test.ts` et `decision-request` (core), `datasets.test.ts` (import de fichiers, colonnes, étiquetage, Action attendue, épinglage, pré-étiquetage), `dataset-import.test.ts` (GreenMail : période et plafond, recherche, journal avec Annulation), `undo` inchangé. Parcours Playwright `banc.pw.ts` (clavier, suggestion, épinglage) et `journal.pw.ts` complété (correction après Annulation).
