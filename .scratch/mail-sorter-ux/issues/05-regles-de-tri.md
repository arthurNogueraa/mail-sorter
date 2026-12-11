# 05: Règles de tri

**What to build:** Profils, Catégories, Banc d'essai et Comparaisons sont réunis sous « Règles de tri », dans le langage Console : on lit ses règles comme une liste claire, on les teste et on compare sans quitter l'écran.

**Blocked by:** 02 « Coquille, navigation et palette de commandes »

**Status:** done

- [x] Liste des Profils et éditeur restructurés
- [x] Banc d'essai : le tableau d'étiquetage au premier plan, raccourcis visibles
- [x] Comparaison et calibration lisibles

## Comments

- « Règles de tri » : en-tête qui explique ce qu'est un Profil, liste compacte (une ligne par Profil : Catégories principales, Version, modèle, Exporter, Modifier) au lieu de grandes cartes, état vide avec « Créer un Profil ».
- Éditeur : en-tête collant (Version, Historique, Fermer, Enregistrer toujours visibles) et sommaire des sections. Le sommaire est fait de boutons qui font défiler la page, pas de liens : l'app route par l'ancre de l'URL. Lignes de Catégories allégées (actions discrètes, visibles au survol ou au focus).
- Jeu de données : fil d'Ariane, barre d'avancement de l'étiquetage, onglets **Étiquetage** (par défaut, ou **Ajouter des emails** si le Jeu est vide) / **Comparer**. Après un import, retour automatique à l'étiquetage. Barre d'outils du tableur (pré-étiquetage, Profil où épingler) et raccourcis en touches visibles au-dessus du tableau. Actions de ligne (Épingler, Retirer) discrètes.
- Banc d'essai : phrase d'explication, création en ligne, liste des Jeux avec barre d'avancement.
- Comparaison : verdict mis en évidence (encadré coloré). Le vocabulaire statistique (F1, IC 95 %) reste : c'est l'outil de mesure, destiné à qui veut comparer finement.
- Tests : onglet « Comparer » dans les parcours de Comparaison ; nettoyage du dossier de données des tests rendu robuste (ENOTEMPTY pendant l'arrêt du serveur).
