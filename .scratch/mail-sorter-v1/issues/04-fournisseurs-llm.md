# 04: Fournisseurs LLM

**What to build:** L'administrateur peut enregistrer un Fournisseur OpenAI-compatible (URL de base configurable : OpenAI, OpenRouter, Ollama, LM Studio) ou Anthropic natif, tester un appel et lister ses modèles. Démontrable par l'API et une commande CLI de développement. Référence : PRD §3.3, ticket de carte « Abstraction multi-fournisseurs LLM et sortie structurée ».

**Blocked by:** 03 « Secrets chiffrés et clé maîtresse »

**Status:** done

- [x] Créer, modifier, supprimer un Fournisseur ; la clé est un secret en écriture seule
- [x] « Tester » envoie un appel minimal et rapporte succès, latence et erreur lisible
- [x] La liste des modèles est récupérée (`/models`, `/api/tags` selon le type) et **filtrée pour ne proposer que des modèles de décision** : texte vers texte, avec sortie structurée JSON ou appel d'outils. Sont exclus les modèles d'embedding, d'image, d'audio, de modération et de rerank (demande de l'utilisateur, 2026-12-11)
- [x] Un modèle non conforme ne peut pas être choisi pour un Profil ; un modèle dont les capacités sont inconnues (ex. Ollama, LM Studio) est accepté seulement après un test de sortie structurée réussi (côté Fournisseurs : `selectable` et validation ; le refus lors du choix d'un Profil reste à brancher dans « Profil de décision : classer un email »)
- [x] Deux adaptateurs seulement (OpenAI SDK avec baseURL, Anthropic SDK) derrière une interface commune ; aucune dépendance Vercel
- [x] Tests avec des Fournisseurs simulés pour les deux adaptateurs

## Comments

2026-12-11 : implémenté en TDD sur 4 seams validés : classement des modèles (core), adaptateurs contre un faux serveur, API HTTP, commande CLI de dev.
- **Classement** (`classifyModel`, `packages/core`) :
  - Anthropic : toujours « décision ».
  - OpenRouter : « décision » si le modèle prend du texte en entrée, ne produit que du texte, et accepte `structured_outputs`, `response_format` ou `tools`. Sinon il est exclu, avec la raison.
  - OpenAI, Ollama, LM Studio : les noms typés (embed, whisper, tts, transcribe, audio, realtime, dall-e, gpt-image, moderation, rerank…) sont exclus. Les autres sont « à tester ».
- **Adaptateurs** : les vrais SDK `openai` (URL configurable) et `@anthropic-ai/sdk`, testés contre un faux serveur HTTP local. Les entrées au format OpenRouter (`architecture`, `supported_parameters`) sont reconnues sans tenir compte de l'hôte. `testCall` mesure la latence et traduit les erreurs (401/403, 404, 429, injoignable). `testStructuredOutput` envoie un `response_format` `json_schema` strict et valide la réponse avec zod.
- **À savoir** : le SDK Anthropic 1.20 envoie la clé en `Authorization: Bearer`, pas en `x-api-key`. Le test vérifie seulement que la clé est transmise.
- **API** :
  - routes : `GET/POST /api/providers`, `GET/PATCH/DELETE /api/providers/:id`, `POST …/test`, `GET …/models`, `POST …/models/validate` ;
  - la clé n'est jamais renvoyée, seule sa forme masquée l'est ;
  - les modèles exclus n'apparaissent pas ;
  - un modèle « à tester » devient `selectable` après validation, enregistrée dans la table `validated_models` (migration `0002_providers`, avec `PRAGMA foreign_keys = ON` pour la suppression en cascade).
- **CLI de dev** : `mail-sorter providers list | models <id> | test <id> <modèle> --data-dir …`. Elle n'affiche jamais une clé en clair (testé sur le binaire réel).
- **Vérifications** : 71 tests verts, Biome, `tsc` et Docker OK.
- **Reporté** : l'API n'a pas encore d'authentification, prévue au ticket « UI de base et accès Docker ». Le blocage d'un modèle non choisissable au moment de configurer un Profil se fera avec le ticket « Profil de décision ». Le test de sortie structurée côté Anthropic se contente d'un appel simple, puisque tous les modèles Claude sont classés « décision ».
