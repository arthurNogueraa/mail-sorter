# Contenu d'un Profil de décision et entrée du modèle

Type: grilling
Status: resolved
Blocked by: —

## Question

Que contient exactement un Profil de décision, et que voit le modèle ? À trancher : parties de l'email envoyées (expéditeur, destinataires, sujet, corps texte tronqué à N caractères, noms des pièces jointes, en-têtes `List-Unsubscribe`…) ; instructions libres ou gabarit guidé ; paramètres du modèle (température, modèle de repli) ; forme de la sortie (Catégories avec confiance, justification courte ?) ; seuil de confiance ; exemples few-shot tirés d'un Jeu de données ? Comment présenter au modèle l'arbre de Catégories (hiérarchiques, feuille visée, parent en repli, voir [Modèle de la Stratégie de rangement](04-strategie-de-rangement.md)) dans un schéma JSON portable. Ce qui est versionné quand on modifie un Profil (pour que les résultats d'une Comparaison restent interprétables).

## Answer

Décidé avec l'utilisateur le 2026-12-11.

**Contenu d'un Profil de décision :**
- **Modèle** : Fournisseur et modèle, **modèle de repli** optionnel (autre modèle ou autre Fournisseur si le premier échoue), **température** (ignorée pour les modèles qui la refusent). Pas de plafond de coût ni de délai réglable en v1.
- **Entrée réglable par Profil**, par cases à cocher :
  - activés par défaut : expéditeur (nom et adresse), sujet, date, destinataires (À / Cc), **corps nettoyé et tronqué** (HTML converti en texte, citations et signatures retirées si possible, 2 000 caractères par défaut, réglable) ;
  - activables : noms et types des pièces jointes (jamais leur contenu), en-têtes `List-Id` / `List-Unsubscribe`.
- **Instructions** : l'app construit le prompt (rôle, arbre des Catégories avec chemins et descriptions, format de sortie) et l'utilisateur ajoute des **consignes libres**. Le prompt complet est consultable en lecture.
- **Exemples épinglés** (few-shot) : emails étiquetés tirés d'un Jeu de données. Ils sont **exclus automatiquement de l'évaluation** de ce Profil dans une Comparaison.
- **Sortie** : un **score 0–1 par Catégorie** et une **justification d'une phrase**. Schéma JSON **aplati** : une propriété requise par Catégorie, identifiant stable, chemin « Pro > Factures » dans la description, `additionalProperties: false`, borne 0–1 vérifiée côté client. Les règles de l'arbre (feuille visée, parent en repli, enfant prioritaire sur le parent) s'appliquent après la réponse.
- **Seuil** : un seuil global par Profil, **surchargeable par Catégorie**. Le Banc d'essai **propose des seuils calibrés** que l'utilisateur accepte d'un clic.
- **Masquage** optionnel, désactivé par défaut : adresses e-mail, téléphones, IBAN et numéros de carte remplacés par des jetons avant l'appel.
- **Stratégie de rangement** (voir [Modèle de la Stratégie de rangement](04-strategie-de-rangement.md)).

**Versionnage** : toute modification crée une **version immuable**. Les Comparaisons et le journal pointent une version exacte, et on peut revenir à une version précédente.
