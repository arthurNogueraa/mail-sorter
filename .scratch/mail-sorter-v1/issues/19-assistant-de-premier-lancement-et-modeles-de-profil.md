# 19: Assistant de premier lancement et modèles de Profil

**What to build:** Un nouvel administrateur est guidé jusqu'à une première Boîte triée en Mode simulation. Référence : PRD §3.6, ticket de carte « Premier lancement et accès à l'UI ».

**Blocked by:** 07 « Écrans Fournisseurs et Boîtes », 10 « Éditeur de Profils »

**Status:** done

- [x] Étapes : compte admin (Docker seulement), Fournisseur avec test, Boîte avec test, Profil à partir d'un modèle ; chaque étape peut être sautée et reprise
- [x] Modèles Personnel, Professionnel, Indépendant / mixte et Vide
- [x] La Boîte créée est activée en Mode simulation
- [x] Test Playwright du parcours complet

## Comments

- L'avancement **se déduit des données** (un compte, un Fournisseur, une Boîte, un Profil, une Boîte active avec un Profil). Créer une Boîte depuis l'écran Boîtes fait donc aussi avancer l'assistant. Seuls « sauter une étape » et « fermer l'assistant » sont enregistrés (réglage `onboarding`).
- L'assistant s'ouvre tout seul à l'arrivée sur l'accueil tant qu'il n'est ni terminé ni fermé. « Terminer plus tard » le ferme. Le lien « Premiers pas » reste dans le menu jusqu'à la fin.
- Étape Compte : celle de l'écran de configuration existant, affichée comme faite. Dans l'app installée (ticket 25), elle sera faite d'office.
- Étapes Fournisseur et Boîte : on réutilise les formulaires existants. Pour le Fournisseur, le « test » charge la liste des modèles de décision, ce qui prouve que l'adresse et la clé marchent. Pour la Boîte, le test de connexion et la confiance dans le certificat font déjà partie du formulaire.
- Modèles de Profil dans `core` (`PROFILE_TEMPLATES`, `profileFromTemplate`) : Personnel, Professionnel, Indépendant / mixte, et Vide (seulement « Important », car un Profil doit avoir au moins une Catégorie). Tous ont « Important » laissée en place et des réglages prudents : **masquage activé**, température 0, seuil 0,6, Stratégie par défaut. La création passe par le même chemin que la création manuelle, donc le modèle doit être un modèle de décision choisissable.
- Activation : Profil affecté, Mode simulation forcé, puis activation (point de départ = maintenant). L'écran final indique comment quitter la simulation.
- Tests : `profile-templates.test.ts` (core : validité, réglages prudents, « Important » en place), `onboarding.test.ts` (progression, étape sautée puis reprise, fermeture, modèles, création depuis un modèle), parcours Playwright `premiers-pas.pw.ts` (parcours complet avec GreenMail et le faux LLM) et `premier-lancement.pw.ts` mis à jour (l'assistant fermé ne revient plus).
