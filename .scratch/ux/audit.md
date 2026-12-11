# Audit UX : état de l'interface au 11/12/2026 (v0.1.2)

Les captures sont dans `captures-avant/` : écran 1440 px de large, plus deux captures à 390 px (mobile). Elles sont prises avec un faux modèle de langage. Les écrans qui ont besoin d'une vraie Boîte IMAP apparaissent vides, faute de Docker.

## Le constat

L'interface est un ensemble de formulaires : un formulaire par table de la base, rangés dans un menu de 9 entrées. Rien n'y est faux, mais elle fait travailler l'utilisateur au lieu de lui montrer ce que l'app fait pour lui. La valeur du produit est que ses emails sont rangés tout seuls et qu'il comprend pourquoi. Elle n'est visible nulle part.

## 1. Défauts à corriger quelle que soit la direction choisie

| # | Défaut | Où | Cause |
|---|---|---|---|
| 1 | Grands vides verticaux : le titre flotte au milieu de l'écran et les cartes sont étirées | Boîtes, Profils, Tableau de bord | `.content` est une grille sans `align-content: start` : les lignes s'étirent sur toute la hauteur. |
| 2 | Mots coupés au milieu (« n'i mporte », « probl ème », « mo dèles ») | Réglages, Tableau de bord | `.small { word-break: break-all }` |
| 3 | Contrôles natifs en anglais : « Choose Files / No file chosen » | Banc d'essai, Restauration | `<input type="file">` laissé brut. |
| 4 | Les colonnes ne font que 720 px de large : la moitié droite de l'écran reste vide | Partout | Largeur fixe des cartes. |
| 5 | Sur mobile, le menu devient une rangée coupée (« Premiers pas » sur deux lignes, entrées cachées à droite) et les tableaux de coûts se décalent | Mobile | Aucune navigation conçue pour le mobile. |
| 6 | Pluriels de robot : « 5 email(s) ajouté(s) », « 5 appel(s) sans prix » | Partout | Chaînes à « (s) ». |
| 7 | Coût affiché en `$` sur une interface française, avec « 0,00 $ » mis en avant | Tableau de bord | Devise du Fournisseur affichée telle quelle. |
| 8 | Liens soulignés en bleu par défaut du navigateur, à côté de liens au style de l'app | Tableau de bord | Styles de lien incohérents. |

## 2. Ce qui fait « robot »

**Le premier contact est technique.** Le premier écran demande « le code de configuration affiché dans les logs du serveur ». Ensuite, le premier vrai formulaire porte sur une « Adresse de l'API » et une « Clé d'API ». L'utilisateur n'a encore vu aucun email.

**La navigation reprend la base de données.** Les entrées Boîtes, Profils et Fournisseurs sont la tuyauterie de l'app, pas des tâches. Ce que l'utilisateur veut savoir, c'est :
- ce qui a été rangé et où ;
- pourquoi ;
- comment corriger ;
- combien ça coûte ;
- si tout tourne.

Aujourd'hui, il doit le reconstituer en passant par 4 écrans.

**Le tableau de bord n'a rien à dire.** Il affiche « 0 rangé · 0 laissé en place · 0 simulé · 0 en échec », puis « Coût du mois : 0,00 $ ». Il n'y a ni état vide qui donne envie, ni illustration du tri (boîte de réception → dossiers), ni prochaine action claire.

**Tout a le même poids.** Les boutons sont tous du même bleu, encadrés, avec la même taille. Sur la carte d'un Profil, « Exporter », une case à cocher et « Modifier » sont collés. « Passer cette étape » et « Terminer plus tard » se valent.

**Le cœur du produit est enterré.** Dans le Banc d'essai, 4 formulaires empilés (import, pré-étiquetage, épinglage, comparaison) passent avant le tableau, qui est pourtant l'endroit où l'on travaille. Les raccourcis clavier, le meilleur atout de l'écran, sont en petits caractères gris.

**Les Réglages forment un long défilement de 5 formulaires**, avec 5 boutons Enregistrer et un vocabulaire technique :
- « webhook (JSON générique) » ;
- « niveau des logs du serveur » ;
- un fuseau horaire à taper à la main ;
- une heure saisie comme le nombre « 18 ».

**Le jargon du domaine déborde.** « Version courante », « Profil de référence », « Mode simulation », « Passage » : ce sont des termes de travail qui s'affichent tels quels, avec majuscule.

**Il n'y a aucune identité :**
- pas de logo ;
- une seule couleur ;
- la police système ;
- aucune icône ;
- aucun mouvement ni retour visuel après une action ;
- des états vides réduits à une ligne de texte gris.

## 3. Pistes pour la refonte

1. **Partir des emails.** L'accueil montre les emails rangés : expéditeur, sujet, dossier d'arrivée, raison en une phrase. La correction se fait en un geste (« Pas ici → Factures »), et chaque correction améliore le tri, puisqu'elle devient un exemple épinglé.
2. **Rendre le tri visible.** L'arbre des dossiers et des Catégories devient l'objet central : compteurs, aperçu, glisser-déposer. Le Profil ne se présente plus comme un formulaire, mais comme « vos règles de tri » qu'on lit comme une phrase.
3. **Repenser le premier lancement.** Commencer par ce que l'utilisateur connaît : son adresse email. Choisir un modèle avec un bon réglage par défaut, montrer un aperçu sur ses 20 derniers emails en simulation, puis « Activer ». Le code de configuration et la clé d'API passent en étapes secondaires.
4. **Une navigation en 4 entrées :**
   - Accueil (activité) ;
   - Tri (dossiers, règles, tests) ;
   - Boîtes ;
   - Réglages.
   Le Banc d'essai devient « Tester ces règles », dans le Tri. Les Fournisseurs passent dans les Réglages.
5. **Une vraie identité :** une couleur signature, une police de titres avec du caractère, des icônes cohérentes, des transitions courtes, des états vides illustrés et des chiffres mis en scène (« 1 284 emails rangés ce mois-ci, 3 h gagnées »).
6. **Adapter au mobile :** barre d'onglets en bas, cartes à la place des tableaux.
7. **Réécrire tous les textes à hauteur d'utilisateur :** pluriels corrects, euros, verbes d'action, aucun « (s) ».

## Suite proposée

Trois directions visuelles très différentes, en prototype cliquable sur une même route, avec un sélecteur de variante. Une fois la direction choisie, je refais les écrans un par un, en vérifiant chacun dans les parcours Playwright.
