# 02: Coquille, navigation et palette de commandes

**What to build:** L'app s'organise autour d'une barre latérale courte (Activité, Règles de tri, Boîtes, Réglages), des dossiers de destination avec leurs compteurs, de l'état du prochain Passage, et d'une palette ⌘K pour aller partout ; sur mobile, la navigation reste utilisable.

**Blocked by:** 01 « Fondations visuelles »

**Status:** done

- [x] Barre latérale à 4 entrées ; les anciens écrans restent accessibles sous ces entrées
- [x] Catégories du jour avec compteurs, état « Prochain passage dans… », alertes visibles
- [x] Palette ⌘K : navigation et actions principales, entièrement au clavier
- [x] Mise en page mobile sans débordement

## Comments

- Entrées : **Activité** (Journal, À surveiller), **Règles de tri** (Banc d'essai), **Boîtes**, **Réglages** (Fournisseurs, Sécurité). Les sous-entrées restent visibles : un seul clic pour tout, et aucun écran ne disparaît avant d'avoir été refondu (tickets 03 à 07).
- Compteurs : par **Catégorie retenue** plutôt que par dossier IMAP (le dossier contient le domaine, « Pro/Factures/edf.fr », trop fin pour une vue d'ensemble). Nouveau champ `categoriesToday` de `/api/dashboard` : emails rangés ou simulés depuis minuit, par première Catégorie retenue.
- État du tri (`sortingStatus`, fonction pure testée) : « Aucune Boîte active », « Une Boîte en pause », « Prochain passage dans N min », ou l'heure au-delà d'une heure. Pas de rôle `status` : un libellé rafraîchi toutes les 30 s n'a pas à être annoncé par les lecteurs d'écran.
- Palette : ⌘K ou Ctrl+K partout ; filtre sans tenir compte des accents ; correspondances sur le libellé avant celles sur la section ; motif ARIA combobox + listbox, le focus reste dans le champ. Actions : Ajouter une Boîte, Nouveau Profil, Se déconnecter (ou Trier maintenant dans l'app installée).
- Mobile : la barre latérale s'ouvre par-dessus le contenu depuis « Menu » et se referme après un choix.
- La déconnexion passe en bas de la barre latérale.
