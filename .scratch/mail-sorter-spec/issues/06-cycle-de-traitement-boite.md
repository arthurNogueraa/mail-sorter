# Cycle de traitement d'une Boîte

Type: grilling
Status: resolved
Blocked by: 04

## Question

À chaque déclenchement de la Planification, que fait-on exactement ? À trancher : quels emails sont candidats (nouveaux depuis le dernier UID vu, non lus, plus récents que N jours, dossiers surveillés) ; comment éviter de retraiter un email (état local en base ; un mot-clé IMAP comme `$Sorted` n'est pas portable, Exchange refuse les mots-clés personnalisés) ; que se passe-t-il quand l'utilisateur a déjà déplacé l'email à la main ; reprise après une erreur IMAP ou LLM ; ordre et concurrence entre Boîtes ; ce que le Mode simulation journalise ; premier lancement sur une Boîte qui contient déjà des milliers d'emails (rétro-traitement ou non).

## Answer

Décidé avec l'utilisateur le 2026-12-11.

- **Candidats** : les emails arrivés **depuis le dernier Passage** dans les **Dossiers surveillés**, lus ou non. Par défaut, on surveille seulement INBOX ; la liste est réglable par Boîte, et un dossier de destination n'est jamais surveillé. Chaque Passage traite au plus **50 emails** par défaut (réglable par Boîte), et le reste attend le Passage suivant.
- **Activation** : elle fixe un **point de départ** ; seuls les emails futurs sont traités. L'historique ne passe que par un **Rattrapage** lancé à la main : choix d'une période, estimation du coût, Mode simulation conseillé.
- **Déjà traité** : un **registre local** en SQLite, indexé par Message-ID et une empreinte, avec UID/UIDVALIDITY en complément et `X-GM-MSGID` sur Gmail. Aucun mot-clé IMAP n'est utilisé pour ça. Le registre est conservé sans limite et ne contient que des identifiants.
- **Email déplacé ou supprimé à la main** avant l'Action : on n'y touche plus, et le journal note « déplacé par l'utilisateur ».
- **Échec LLM** (erreur, délai, réponse invalide, après le modèle de repli) : l'email reste en place, marqué « en échec ». Il est retenté aux **3 Passages suivants**, puis abandonné et signalé dans l'UI, avec une relance manuelle possible.
- **Échec IMAP** : une erreur réseau est retentée au Passage suivant. Des **identifiants refusés mettent la Boîte en pause**, pour éviter que le serveur bloque le compte, jusqu'à ce que l'utilisateur corrige.
- **Concurrence** : les Boîtes tournent **en parallèle**, avec une limite globale réglable (3 par défaut). Une Boîte n'a **jamais deux Passages simultanés** : si le précédent n'est pas fini, le créneau est sauté.
- **Sortie du Mode simulation** : l'UI propose d'**appliquer**, en totalité ou par sélection, les décisions simulées encore valables (email toujours en place). Sinon, on repart du prochain email.
- **Changement de Profil ou de Version** : il ne s'applique qu'aux nouveaux emails. Pour retraiter une période, on passe par le Rattrapage.
- **Journal des décisions** : Catégories, scores, justification, Action, Version de Profil et coût, conservés **90 jours** (réglable).
