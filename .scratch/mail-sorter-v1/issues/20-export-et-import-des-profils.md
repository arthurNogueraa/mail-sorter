# 20: Export et import des Profils

**What to build:** Un Profil se partage sous forme de fichier YAML et s'importe dans une autre installation. Référence : PRD §3.2, ticket de carte « Format d'export et d'import des Profils de décision ».

**Blocked by:** 10 « Éditeur de Profils »

**Status:** ready-for-agent

- [ ] Export d'une Version (courante ou historique) en YAML avec `formatVersion` ; JSON Schema publié dans le dépôt
- [ ] Jamais de secret ; Fournisseur référencé par nom et type
- [ ] Exemples épinglés exclus par défaut, inclus sur demande avec avertissement et masquage
- [ ] Écran d'import : résumé, association à un Fournisseur local (présélection), vérification du modèle, choix « nouvelle Version » ou « nouveau Profil » en cas de conflit
- [ ] Formats plus anciens migrés ; format plus récent refusé avec message clair ; JSON accepté
- [ ] Test aller-retour export → import identique
