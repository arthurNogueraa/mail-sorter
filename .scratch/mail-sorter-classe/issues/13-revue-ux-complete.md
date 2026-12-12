# 13 : Revue UX complète (contrôles, espacements, états)

**What to build:** une interface au niveau professionnel : tous les champs, listes et boutons d'une même ligne ont la même hauteur et le même retrait, les écrans suivent une échelle d'espacement et de texte, les états (pause, alerte, mise à jour) sont lisibles sans crier.

**Blocked by:** 10, 11, 12

**Status:** done

- [x] Contrôles : 36 px (champs, listes, boutons), 28 px en compact ; retrait 12 px ; rayon 8 px
- [x] Liste déroulante dessinée (chevron), cases à cocher et radios dans la charte
- [x] Formulaires en ligne alignés sur le bas des contrôles
- [x] Échelle de texte (24 / 16 / 14 / 13 / 12) et trois rôles de texte (principal, secondaire, discret)
- [x] Navigation : rangées de 32 px, sous-rangées de 28 px
- [x] Bannières et états : surface neutre + pastille de couleur, plus de fonds jaunes ou rouges
- [x] Cartes alignées sur l'en-tête de page ; Réglages limités à 760 px de large
- [x] Montants au format français partout
- [x] Erreur « secret à ressaisir » : 409 avec un message clair au lieu d'une erreur 500

## Comments

Audit sur une copie des données réelles (captures avant : `.scratch/mail-sorter-classe/ux/avant/`, après : `ux/apres/`, thème clair : `ux/clair/`). Constats de départ :
- Hauteurs : listes déroulantes natives ~30 px, champs ~37 px, boutons ~37 px, boutons « small » ~27 px, contrôle segmenté ~32 px, sur les mêmes lignes.
- Cartes larges plafonnées à 1 040 px quand l'en-tête et ses boutons occupent toute la largeur ; champs des Réglages étirés sur ~1 000 px.
- Bannières à fond jaune ou rouge et bordure colorée, empilées.
- Pastilles d'état à fond coloré, points finaux sur des libellés.
- Montants « 0.00 $ » à côté de « 0,0018 $ ».
- Bouton principal bleu pour « Renouveler la clé maîtresse » (action sensible) : passé en secondaire.
- Une erreur 500 brute quand un secret doit être ressaisi.

Choix : hauteur fixe des contrôles par jeton (`--control-h`), libellés en texte secondaire 13 px, espacement des cartes par la grille (pas de marges propres aux paragraphes), halo du bouton principal réduit à une ombre courte. Le logo et le halo demandés par l'utilisateur sont gardés.

### Suite (demandes du 12/12/2026 : panneau, barres de confiance, Fournisseurs, Sécurité)
- Liste de l'Activité : la barre de confiance (identique partout) devient un pourcentage lisible, en orange quand le tri a hésité.
- Panneau de détail : « Annuler le rangement » juste sous la destination (là où on lit où l'email est allé) ; 4 scores affichés, les autres repliés ; fondu en bas pour signaler qu'il défile, avec un retrait qui laisse le dernier élément visible.
- Fournisseurs : en-tête (nom, type, adresse, actions compactes), alerte en ligne « Ressaisir la clé » au lieu d'une erreur brute répétée, faits clés (clé, coût du mois et jauge de budget), sections Modèles et Prix séparées par un filet, rangées de même hauteur. Coûts du mois : un chiffre principal puis des tableaux compacts, montants alignés à droite sans retour à la ligne.
- Sécurité : cartes séparées (Accès, Reverse proxy, Renouveler la clé maîtresse), faits en deux colonnes, action sensible en bouton secondaire avec une explication.
- Réglages : le contenu prend la largeur de l'en-tête et des onglets (plus de colonne de 760 px qui s'arrêtait au milieu) ; seuls les champs gardent 560 px de large. Onglets alignés sur le titre ; titre de section et bouton sur la même ligne.
- Menu mobile : panneau opaque (la barre latérale translucide laissait voir le contenu dessous), avec un fondu à l'ouverture.
