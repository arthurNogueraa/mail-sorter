# 04: Fournisseurs LLM

**What to build:** L'administrateur peut enregistrer un Fournisseur OpenAI-compatible (URL de base configurable : OpenAI, OpenRouter, Ollama, LM Studio) ou Anthropic natif, tester un appel et lister ses modèles. Démontrable par l'API et une commande CLI de développement. Référence : PRD §3.3, ticket de carte « Abstraction multi-fournisseurs LLM et sortie structurée ».

**Blocked by:** 03 « Secrets chiffrés et clé maîtresse »

**Status:** ready-for-agent

- [ ] Créer, modifier, supprimer un Fournisseur ; la clé est un secret en écriture seule
- [ ] « Tester » envoie un appel minimal et rapporte succès, latence et erreur lisible
- [ ] La liste des modèles est récupérée (`/models`, `/api/tags` selon le type)
- [ ] Deux adaptateurs seulement (OpenAI SDK avec baseURL, Anthropic SDK) derrière une interface commune ; aucune dépendance Vercel
- [ ] Tests avec des Fournisseurs simulés pour les deux adaptateurs
