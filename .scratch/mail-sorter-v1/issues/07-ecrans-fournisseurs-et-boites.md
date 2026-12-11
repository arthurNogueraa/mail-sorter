# 07: Écrans Fournisseurs et Boîtes

**What to build:** Depuis l'UI, l'administrateur crée, teste et modifie ses Fournisseurs et ses Boîtes, sans jamais revoir un secret enregistré. Référence : PRD §3.1, §3.3.

**Blocked by:** 04 « Fournisseurs LLM », 05 « Boîtes IMAP », 06 « UI de base et accès Docker »

**Status:** ready-for-agent

- [ ] Liste, création, édition, suppression des Fournisseurs avec bouton « Tester » et choix du modèle
- [ ] Liste, création, édition des Boîtes avec test de connexion, choix des Dossiers surveillés dans l'arborescence et du Dossier racine
- [ ] Les champs secrets sont en écriture seule (remplacer, jamais afficher)
- [ ] Épinglage d'un certificat auto-signé avec affichage de l'empreinte
- [ ] Tests Playwright des deux écrans
