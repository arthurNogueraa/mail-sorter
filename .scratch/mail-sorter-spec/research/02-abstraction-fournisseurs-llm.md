# Abstraction multi-fournisseurs LLM et sortie structurée

Ticket : `issues/02-abstraction-fournisseurs-llm.md`. Recherche faite le 2026-12-11 sur les docs officielles et le code source des dépôts. Versions relevées ce jour-là : LiteLLM v1.113.2, Instructor v1.18.0, Pydantic AI v2.80.0, Prism v0.103.0, openai-php/client v0.22.0, anthropic-sdk-php v1.20.0 (pages « releases » GitHub de chaque dépôt).

## TL;DR

- **Python** : deux adaptateurs fins sur les SDK officiels (`openai` avec `base_url` pour OpenAI, OpenRouter, Ollama et LM Studio ; `anthropic` pour Claude), plus un modèle Pydantic qui valide la sortie. LiteLLM fait tout en un seul appel (mapping Anthropic, coût, exceptions), mais pour un seul type d'appel (classifier un email) il ajoute une grosse dépendance qui bouge vite. Pydantic AI vaut le coup seulement si on veut ses modes de sortie de repli tout faits.
- **TypeScript** : Vercel AI SDK (`generateText` + `Output.object`), avec `@ai-sdk/anthropic` et `@ai-sdk/openai-compatible` (ou le provider OpenRouter). C'est l'option la plus complète des trois écosystèmes.
- **PHP** : Prism. Il couvre OpenAI, Anthropic, OpenRouter et Ollama, mais il exige Laravel. Sans Laravel : `openai-php/client` + `anthropic-sdk-php`, chacun derrière son adaptateur.
- **Compatibilité OpenAI d'Anthropic** : à éviter en production. Anthropic la présente comme une couche de test, elle ignore `strict` sur les tools et `logprobs` (source plus bas).
- **Confiance** : un score « auto-déclaré » par le LLM n'est pas une probabilité calibrée. Il faut le traiter comme un score brut à calibrer sur le banc d'essai (ticket 03), avec des seuils par catégorie. Les logprobs existent chez OpenAI et chez certains modèles OpenRouter, mais pas chez Anthropic, et Ollama ne les expose pas via son API OpenAI-compatible.

## Tableau comparatif

| Bibliothèque | Fournisseurs couverts sans duplication | Sortie structurée | Si `json_schema` n'est pas supporté | Coût / tokens par appel | Erreurs, retries, débit | Découverte des modèles |
|---|---|---|---|---|---|---|
| **LiteLLM** (Py) | Tous, via le préfixe `provider/model` | `response_format` json_schema traduit par fournisseur ; pour Anthropic : `output_format` natif ou tool JSON forcé selon le modèle [L1][L5] | Validation côté client optionnelle (`enable_json_schema_validation`) ; `supports_response_schema()` pour tester avant l'appel [L1] | `response._hidden_params["response_cost"]`, `completion_cost()` ; table de prix communautaire, `register_model` pour les modèles locaux [L2] ; lit `usage.cost` d'OpenRouter [L6] | Exceptions mappées sur celles d'OpenAI (`RateLimitError`…), `num_retries`, `fallbacks`, Router avec cooldown [L3][L4] | `get_valid_models(check_provider_endpoint=True)` (OpenAI, Anthropic, Gemini… ; OpenRouter et Ollama ne sont pas listés) [L7] |
| **SDK `openai` + `anthropic`** (Py/TS) | 2 adaptateurs : `openai` + `base_url` (OpenAI, OpenRouter, Ollama, LM Studio), `anthropic` (Claude) | `chat.completions.parse(response_format=PydanticModel)` [O3] ; Anthropic `messages.parse(output_format=...)` [A1] | À gérer soi-même (repli `json_object` + validation) | `usage` standard ; le `cost` d'OpenRouter se lit comme champ extra (`usage.model_extra`) [O2] | 2 retries par défaut sur connexion/408/409/429/5xx, `max_retries` réglable [O1][A3] | `client.models.list()` sur OpenAI-compatible ; Anthropic `GET /v1/models` [A3] |
| **Instructor** (Py) | Plusieurs via `from_provider("openai/…")` | Modes `TOOLS` (défaut OpenAI), `JSON`, `MD_JSON` [I1] | On change de mode (`JSON`) | Celui du client sous-jacent | `max_retries` = nouvelle demande au modèle quand la validation échoue (0 par défaut) [I1] | Non |
| **Pydantic AI** (Py) | Providers dédiés (OpenRouter, Anthropic…) + `OpenAICompatibleProvider(base_url=…)` [P2] | `ToolOutput` (défaut), `NativeOutput`, `PromptedOutput` [P1] | `PromptedOutput` (schéma dans le prompt), à choisir explicitement [P1] | `result.usage` (`RunUsage`) [P1] | `ModelRetry` + budget `retries={'output': N}` (1 par défaut) [P1] | Non documenté |
| **Vercel AI SDK** (TS) | `@ai-sdk/anthropic`, `@ai-sdk/openai`, `@ai-sdk/openai-compatible`, provider OpenRouter | `generateText({ output: Output.object({ schema }) })`, schéma Zod/Valibot/JSON Schema [V1] | openai-compatible sans `supportsStructuredOutputs` : envoie `json_object` et émet un warning « unsupported » [V2][V3] ; Anthropic `structuredOutputMode: "auto"` (`outputFormat`, sinon tool `json`) [V5] | `result.usage` ; `metadataExtractor` pour les champs propres au fournisseur [V2] ; OpenRouter : `providerMetadata.openrouter.usage.cost` [V6] | `maxRetries` (2 par défaut), `timeout`, `abortSignal` [V4] ; `AI_NoObjectGeneratedError` [V1] | Non documenté (pages consultées) |
| **Prism** (PHP, Laravel) | Anthropic, OpenAI, OpenRouter, Ollama, Mistral, Groq, Gemini, xAI, DeepSeek… [R7] | `Prism::structured()->withSchema(...)` ; OpenAI strict par défaut ; Anthropic natif [R1] | `usingStructuredMode(StructuredMode::Json)` pour les serveurs compatibles sans json_schema [R1] | `$response->usage->promptTokens/completionTokens` ; OpenRouter : tokens de cache/raisonnement, `cost` seulement dans `$response->raw` [R1][R3][R6] | `PrismRateLimitedException` (avec `rateLimits`), `PrismProviderOverloadedException`, `PrismStructuredDecodingException` [R2] ; `withClientRetry(3, 100)` [R5] | Non : appel HTTP direct |
| **openai-php/client** (PHP) | Tout OpenAI-compatible via `withBaseUri()` [H1] | Paramètres passés tels quels (tableau) | À gérer soi-même | `usage->promptTokens/completionTokens` ; classe typée sans champ `cost` [H2] | `ErrorException`, `RateLimitException`, `TransporterException` [H3] ; `meta()` donne les en-têtes `x-ratelimit-*` [H1] ; retry non documenté | `$client->models()->list()` [H1] |

## Détails par point du ticket

### 1. Sortie structurée pour du multi-étiquettes avec confiance

Ce que chaque fournisseur impose au schéma :

- **OpenAI strict** : tous les champs doivent être dans `required`, `additionalProperties: false` est obligatoire, `minimum`/`maximum`/`multipleOf` sont supportés, `allOf`/`not`/`if` ne le sont pas, et un schéma peut compter jusqu'à 5000 propriétés sur 10 niveaux [O4].
- **Anthropic** (`output_config.format` ou `strict: true` sur un tool) : `additionalProperties` doit valoir `false`, `minItems` n'accepte que 0 ou 1, `oneOf` n'est pas supporté (il faut `anyOf`). `minimum`/`maximum` ne sont pas appliqués par l'API : les helpers du SDK les retirent du schéma puis les revérifient côté client [A1]. Changer la structure du schéma invalide le cache de grammaire, gardé 24 h [A1].
- **Ollama** : paramètre `format` (un JSON Schema) sur `/api/chat`, ou `response_format` sur l'API OpenAI-compatible. Ollama recommande de remettre aussi le schéma dans le prompt et de baisser la température. La structured output n'est pas disponible sur Ollama cloud [OL1].
- **LM Studio** : `response_format` json_schema, appliqué par grammaire llama.cpp (GGUF) ou par Outlines (MLX). Le doc prévient que les modèles de moins de 7B gèrent mal la sortie structurée [LM1].
- **OpenRouter** : le support dépend de l'*endpoint*, pas seulement du modèle. Un modèle qui ne le supporte pas renvoie une erreur. `provider.require_parameters: true` limite le routage aux endpoints compatibles, et le plugin *Response Healing* répare le JSON mal formé (hors streaming) [OR1].

Forme de schéma qui passe partout : un objet avec **une propriété par catégorie**, toutes `required`, chacune `{ "type": "number" }` (plus éventuellement un booléen `assigned`), et `additionalProperties: false`. On évite ainsi `minItems > 1`, `oneOf` et les champs optionnels. L'AI SDK bascule d'ailleurs sur le tool JSON quand un schéma Anthropic a plus de dix propriétés optionnelles [V5]. Les catégories étant définies par l'utilisateur, le schéma est généré à l'exécution. La borne 0–1 se vérifie côté client, puisqu'Anthropic n'applique pas `minimum`/`maximum` [A1].

Point de vigilance Anthropic : les modèles récents (Opus 5.5, Sonnet 5.5, Fable 5.1/5.2) renvoient une 400 sur un `tool_choice` forcé. Les bibliothèques qui passent encore par un « tool de sortie forcé » doivent donc utiliser la sortie native. Prism le documente (`use_tool_calling` n'est utile que pour les anciens modèles) [R1], l'AI SDK retombe sur `outputFormat` avec un warning [V5], et LiteLLM ne force le tool que si `response_format_tool_can_be_forced` le permet [L5].

### 2. Fournisseur sans `json_schema` (modèles locaux, certains modèles OpenRouter)

- **AI SDK, openai-compatible** : sans `supportsStructuredOutputs: true`, le provider envoie `response_format: { type: "json_object" }` sans le schéma et ajoute un warning `unsupported` (code source [V3]). Le schéma est ensuite validé côté client, avec `AI_NoObjectGeneratedError` en cas d'échec [V1]. Il faut alors décrire le schéma dans le prompt soi-même.
- **LiteLLM** : `supports_response_schema()` et `get_supported_openai_params()` pour tester avant l'appel, `enable_json_schema_validation=True` pour valider après coup [L1]. La doc ne dit pas ce qui se passe exactement quand le modèle ne supporte pas le schéma (rejet ou dégradation silencieuse) : à tester.
- **Pydantic AI** : `PromptedOutput` met le schéma dans les instructions. La doc le décrit comme « often the least reliable approach » [P1].
- **Prism** : `StructuredMode::Json` [R1]. Le doc du provider Ollama affirme qu'Ollama n'a pas de mode JSON natif et que Prism ajoute des instructions au prompt [R4]. Pourtant le code actuel du handler `Ollama/Handlers/Structured.php` envoie bien `'format' => $request->schema()->toArray()` à `/api/chat` [R8] : la doc est en retard sur le code.
- **OpenRouter** : erreur explicite plutôt que dégradation [OR1]. On peut filtrer d'avance avec `GET /api/v1/models?supported_parameters=structured_outputs` [OR1][OR3].

Quelle que soit la bibliothèque, le pipeline doit prévoir : validation stricte de la réponse → nouvelle demande au modèle avec l'erreur (Instructor `max_retries` [I1], Pydantic AI `ModelRetry` [P1]) → au-delà de N échecs, email marqué « non classé ».

### 3. Coût et tokens par appel

- **OpenRouter** renvoie toujours l'usage complet. `usage: {include: true}` est obsolète et sans effet. Champs : `cost`, `prompt_tokens`, `completion_tokens`, `prompt_tokens_details.cached_tokens` et `cost_details.upstream_inference_cost` (BYOK). On peut aussi relire l'usage après coup par l'`id` via l'endpoint generation [OR2].
- **Anthropic et OpenAI** ne renvoient que des tokens, sans coût : il faut une table de prix locale. LiteLLM en embarque une (communautaire, mise à jour via `api.litellm.ai`, ou `LITELLM_LOCAL_MODEL_COST_MAP`) [L2].
- **Ollama / LM Studio** : coût nul, mais les tokens restent utiles pour mesurer la latence et la taille des prompts. La table OpenRouter de `/api/v1/models` donne `pricing.prompt`/`pricing.completion` par token [OR3], ce qui peut servir de table de prix pour les modèles routés par OpenRouter.
- **Accès au `cost` OpenRouter selon la bibliothèque** : LiteLLM le lit et le met dans `response_cost` [L6] ; le SDK `openai` Python l'expose comme champ extra (`response.usage.model_extra`) [O2] ; l'AI SDK le donne via le provider OpenRouter (`providerMetadata.openrouter.usage.cost`) [V6] ou un `metadataExtractor` [V2] ; Prism le garde dans `$response->raw` [R6] ; avec openai-php il est perdu, la classe `CreateResponseUsage` ne garde que les tokens [H2].

### 4. Erreurs, retries, limites de débit

- **SDK officiels OpenAI et Anthropic** : 2 retries par défaut avec backoff exponentiel sur les erreurs de connexion, 408, 409, 429 et ≥500 [O1][A3].
- **Couche compat Anthropic** : renvoie `retry-after` et `x-ratelimit-remaining-*` [A2].
- **LiteLLM** : exceptions qui héritent des classes OpenAI (`RateLimitError` 429, `ContextWindowExceededError`, `JSONSchemaValidationError`, `BudgetExceededError`…), `litellm._should_retry(status)` [L3], `num_retries` et `fallbacks` sans cooldown, cooldown seulement avec le Router [L4].
- **AI SDK** : `maxRetries` (2 par défaut), `timeout` détaillé (`totalMs`, `firstChunkMs`…) [V4].
- **Prism** : `PrismRateLimitedException->rateLimits` (`name`, `limit`, `remaining`, `resetsAt`). Les en-têtes de débit ne sont pas disponibles pour OpenAI, Gemini et xAI [R3]. `withClientRetry()` passe par le client HTTP de Laravel [R5].
- **openai-php** : `RateLimitException`, plus `meta()->requestLimit/tokenLimit` lus dans les en-têtes [H1][H3].

Pour un traitement de boîte mail en tâche de fond, le retry du SDK ne suffit pas : il faut un ordonnanceur avec concurrence bornée par fournisseur, qui respecte `retry-after`, et des retries au niveau du job.

### 5. Découverte des modèles

- **OpenRouter** `GET /api/v1/models` : `id`, `pricing`, `context_length`, `supported_parameters`, `architecture`… Filtre `supported_parameters=` (le modèle doit supporter tous les paramètres listés), plus `limit`, `offset`, `q`, `sort` [OR3]. Exemple utile : `?supported_parameters=structured_outputs`.
- **Ollama** `GET /api/tags` : `name`, `size`, `details.parameter_size`, `quantization_level`… [OL2]. La version OpenAI-compatible est `GET /v1/models` [OL3].
- **Anthropic** `GET /v1/models` : `id`, `display_name`, `max_input_tokens`, `max_tokens`, `capabilities` [A3].
- **LM Studio** : `/v1/models` OpenAI-compatible (lien depuis [LM1], page non lue).
- **Côté bibliothèques**, seul LiteLLM a un helper (`get_valid_models`), et il ne couvre ni OpenRouter ni Ollama [L7]. Dans toutes les stacks, la découverte sera donc un petit appel HTTP par type de fournisseur.

### 6. Pourquoi ne pas passer Claude par la compatibilité OpenAI ?

Ce serait tentant (un seul client pour tout), mais Anthropic présente cette couche comme destinée à tester et comparer les modèles, « not considered a long-term or production-ready solution ». Dans cette couche, `strict` est ignoré sur les tools, `response_format` n'accepte que `json_schema` + `strict: true` (`json_object` renvoie une 400), `logprobs` est ignoré, il n'y a pas de prompt caching, et `usage.*_tokens_details` reste vide [A2]. Il faut donc un adaptateur Anthropic natif.

## Fiabilité des « confidences » et alternatives

**Ce que disent les sources**
- Xiong et al. (ICLR 2024) : quand on demande aux LLM d'exprimer leur confiance, ils « tend to be overconfident, potentially imitating human patterns of expressing confidence » ; l'échantillonnage multiple et la cohérence entre réponses atténuent le problème [C1].
- Tian et al. (2023) : sur des modèles RLHF (ChatGPT, GPT-4, Claude), les confiances verbalisées sont *mieux* calibrées que les probabilités conditionnelles des tokens, avec une erreur de calibration (ECE) souvent réduite de 50 % en relatif. Mesuré sur des QA factuelles (TriviaQA, SciQ, TruthfulQA), pas sur de la classification d'emails [C2].
- Cookbook OpenAI (archivé) sur les logprobs : `logprobs=True` + `top_logprobs` (≤ 5), puis `exp(logprob)` donne une probabilité. Le cookbook prévient que « confidence measures certainty in the classification, not whether the classification is correct » ; il ne lit que le premier token, donc les labels sur plusieurs tokens demandent un traitement à part, et les seuils doivent être validés par des evals [C3].

Ces deux études ne sont pas contradictoires : la confiance verbalisée est un signal exploitable mais biaisé, et sa qualité dépend du modèle et de la tâche. Elle ne vaut une probabilité qu'après calibration sur nos propres données.

**Disponibilité des logprobs**
- OpenAI : oui [C3].
- OpenRouter : seulement pour les modèles dont `supported_parameters` contient `logprobs`, à filtrer via `/api/v1/models` [OR3].
- Anthropic : non (ignoré dans la couche compat, et l'API Messages native ne renvoie pas de logprobs) [A2].
- Ollama via l'API OpenAI-compatible : « Logprobs » non coché dans la doc [OL3]. Pour l'API native, je n'ai pas vérifié.

Comme les logprobs ne sont pas disponibles partout, ils ne peuvent pas servir de mécanisme principal pour un outil multi-fournisseurs. Au mieux, c'est un bonus là où ils existent.

**Proposition pour mail-sorter**
1. Garder le score déclaré par le modèle, mais l'appeler « score » dans le code et dans l'UI, pas « probabilité ».
2. Calibrer par couple (modèle, catégorie) sur le banc d'essai étiqueté (tickets 03 et 09) : seuil de décision par catégorie choisi sur la courbe précision/rappel, et éventuellement une régression isotonique ou de Platt simple pour remapper les scores.
3. Pour les cas ambigus (score proche du seuil) : soit un 2ᵉ appel (self-consistency : N tirages, on vote, et la part de votes sert de confiance [C1]), soit un modèle plus fort. Les tirages coûtent N fois plus et ne sont pas possibles sur les modèles qui refusent `temperature` (Claude 4.7+, d'après [A2]).
4. Là où les logprobs existent, on peut ajouter un signal : poser une question oui/non par catégorie et lire la probabilité du premier token [C3]. Cela coûte un appel par catégorie, donc à réserver à l'évaluation.
5. Sous le seuil, on ne range rien : l'email reste en boîte de réception ou part dans un dossier « à vérifier ». Une erreur de rangement IMAP coûte plus cher qu'une absence de rangement.

## Recommandation par écosystème

**Python / FastAPI**
- Option A, recommandée : un port `Classifier` avec deux adaptateurs (`openai` SDK avec `base_url` configurable, `anthropic` SDK natif) et un modèle Pydantic généré à partir des catégories. Deux dépendances officielles et stables, `parse()` des deux côtés [O3][A1], `cost` OpenRouter lisible via `model_extra` [O2], retries intégrés [O1][A3]. À écrire soi-même : le repli `json_object` pour les modèles locaux, une table de prix pour OpenAI et Anthropic, et la découverte des modèles (3 appels HTTP).
- Option B : LiteLLM, si on veut éviter d'écrire ces trois morceaux (`response_cost`, `supports_response_schema`, exceptions unifiées, mapping Anthropic natif ou tool [L1][L2][L3][L5]). Contreparties : beaucoup de dépendances, une sortie de version quasi quotidienne (v1.113.2 sortie le 2026-12-11) et un comportement de dégradation peu documenté [L1]. Il faut épingler la version.
- Pydantic AI ou Instructor seulement si on veut leurs boucles de validation et de nouvelle demande au modèle toutes faites. Ce sont des frameworks plus larges que le besoin.

**TypeScript / Node**
- Vercel AI SDK : `generateText` + `Output.object` [V1], `@ai-sdk/anthropic` en `structuredOutputMode: "auto"` [V5], et `@ai-sdk/openai-compatible` avec `supportsStructuredOutputs` réglable par fournisseur depuis la config utilisateur [V2]. Pour OpenRouter, le provider officiel OpenRouter donne le coût [V6] ; à défaut, un `metadataExtractor` [V2]. La découverte des modèles reste à écrire en HTTP.

**PHP / Laravel**
- Prism si la stack est Laravel (`laravel/framework ^12|^13` est requis par son `composer.json` [R7]). Il couvre les quatre familles de fournisseurs, avec mode structuré natif ou JSON [R1], exceptions de débit typées [R2][R3] et `raw` pour récupérer le `cost` OpenRouter [R6]. Deux points à surveiller : la doc Ollama est en retard sur le code [R4][R8], et le handler OpenRouter envoie toujours `json_schema` strict [R6], donc il faut vérifier le comportement sur les modèles OpenRouter sans structured outputs (on peut s'en prémunir avec `require_parameters`).
- Sans Laravel : `openai-php/client` (`withBaseUri`) pour les fournisseurs OpenAI-compatibles + le SDK PHP officiel d'Anthropic. Attention, openai-php ne garde pas le `cost` OpenRouter dans ses objets typés [H2] : il faudra un client HTTP brut pour OpenRouter ou un décorateur.

**Points communs à toutes les stacks** : schéma « une propriété par catégorie, toutes requises » ; validation stricte côté client (bornes 0–1 incluses) ; nouvelle demande au modèle en cas d'échec ; seuils calibrés par catégorie ; journalisation de `tokens`, `cost` (ou coût estimé) et `model` par email traité.

## Questions ouvertes

- LiteLLM : que fait exactement `completion()` avec `response_format` json_schema sur un modèle Ollama ou OpenRouter qui ne le supporte pas (erreur, `json_object`, rien) ? Pas documenté [L1], à tester.
- Prism + OpenRouter sur un modèle sans `structured_outputs` : erreur OpenRouter attendue [OR1], à confirmer.
- Logprobs sur l'API native Ollama : non vérifié.

## Sources

- [L1] LiteLLM, JSON mode / structured outputs : https://docs.litellm.ai/docs/completion/json_mode
- [L2] LiteLLM, token usage & cost : https://docs.litellm.ai/docs/completion/token_usage
- [L3] LiteLLM, exception mapping : https://docs.litellm.ai/docs/exception_mapping
- [L4] LiteLLM, reliable completions : https://docs.litellm.ai/docs/completion/reliable_completions
- [L5] LiteLLM, code source `litellm/llms/anthropic/chat/transformation.py` (choix `output_format` natif vs tool `RESPONSE_FORMAT_TOOL_NAME`, `response_format_tool_can_be_forced`) : https://github.com/BerriAI/litellm/blob/main/litellm/llms/anthropic/chat/transformation.py
- [L6] LiteLLM, code source `litellm/llms/openrouter/chat/transformation.py` (lecture de `usage.cost`) : https://github.com/BerriAI/litellm/blob/main/litellm/llms/openrouter/chat/transformation.py
- [L7] LiteLLM, `get_valid_models` / `check_valid_key` : https://docs.litellm.ai/docs/set_keys
- [O1] openai-python README, Retries : https://github.com/openai/openai-python#retries ; openai-node README (maxRetries défaut 2) : https://github.com/openai/openai-node
- [O2] openai-python README, « Undocumented response properties » (`model_extra`) : https://github.com/openai/openai-python#undocumented-response-properties
- [O3] openai-python helpers, `chat.completions.parse()` : https://github.com/openai/openai-python/blob/main/helpers.md
- [O4] OpenAI, Structured Outputs (supported schemas) : https://developers.openai.com/api/docs/guides/structured-outputs
- [A1] Anthropic, Structured outputs : https://platform.claude.com/docs/en/build-with-claude/structured-outputs
- [A2] Anthropic, OpenAI SDK compatibility : https://platform.claude.com/docs/en/cli-sdks-libraries/libraries/openai-sdk
- [A3] Anthropic SDK : `max_retries` 2 par défaut (408/409/429/5xx), Models API `GET /v1/models` (`max_input_tokens`, `max_tokens`, `capabilities`) : skill `claude-api` (référence Anthropic chargée pour cette recherche) et https://github.com/anthropics/anthropic-sdk-python
- [I1] Instructor, patching & modes : https://python.useinstructor.com/concepts/patching/
- [P1] Pydantic AI, Output : https://pydantic.dev/docs/ai/core-concepts/output/
- [P2] Pydantic AI, OpenAI models : https://pydantic.dev/docs/ai/models/openai/
- [V1] AI SDK, Generating structured data : https://ai-sdk.dev/docs/ai-sdk-core/generating-structured-data
- [V2] AI SDK, OpenAI-compatible providers : https://ai-sdk.dev/providers/openai-compatible-providers
- [V3] AI SDK, code source `packages/openai-compatible/src/chat/openai-compatible-chat-language-model.ts` (repli `json_object` + warning) : https://github.com/vercel/ai/blob/main/packages/openai-compatible/src/chat/openai-compatible-chat-language-model.ts
- [V4] AI SDK, Settings (`maxRetries`, `timeout`) : https://ai-sdk.dev/docs/ai-sdk-core/settings
- [V5] AI SDK, provider Anthropic (`structuredOutputMode`) : https://ai-sdk.dev/providers/ai-sdk-providers/anthropic
- [V6] OpenRouter AI SDK provider : https://github.com/OpenRouterTeam/ai-sdk-provider
- [R1] Prism, Structured output : https://prismphp.com/core-concepts/structured-output.html
- [R2] Prism, Error handling : https://prismphp.com/advanced/error-handling.html
- [R3] Prism, Rate limits : https://prismphp.com/advanced/rate-limits.html ; provider OpenRouter : https://prismphp.com/providers/openrouter.html
- [R4] Prism, provider Ollama : https://prismphp.com/providers/ollama.html
- [R5] Prism, `withClientRetry` : https://github.com/prism-php/prism/blob/main/docs/core-concepts/text-generation.md
- [R6] Prism, code source `src/Providers/OpenRouter/Handlers/Structured.php` (`json_schema` strict, `raw`) : https://github.com/prism-php/prism/blob/main/src/Providers/OpenRouter/Handlers/Structured.php
- [R7] Prism, `composer.json` et liste `src/Providers` : https://github.com/prism-php/prism
- [R8] Prism, code source `src/Providers/Ollama/Handlers/Structured.php` (`format` = schéma) : https://github.com/prism-php/prism/blob/main/src/Providers/Ollama/Handlers/Structured.php
- [H1] openai-php/client README (`withBaseUri`, `models()->list()`, `meta()`) : https://github.com/openai-php/client
- [H2] openai-php, `src/Responses/Chat/CreateResponseUsage.php` : https://github.com/openai-php/client/blob/main/src/Responses/Chat/CreateResponseUsage.php
- [H3] openai-php, `src/Exceptions/` : https://github.com/openai-php/client/tree/main/src/Exceptions
- [OR1] OpenRouter, Structured outputs : https://openrouter.ai/docs/features/structured-outputs
- [OR2] OpenRouter, Usage accounting : https://openrouter.ai/docs/use-cases/usage-accounting
- [OR3] OpenRouter, `GET /api/v1/models` : https://openrouter.ai/docs/api/api-reference/models/get-models
- [OL1] Ollama, Structured outputs : https://docs.ollama.com/capabilities/structured-outputs
- [OL2] Ollama, `GET /api/tags` : https://docs.ollama.com/api/tags
- [OL3] Ollama, OpenAI compatibility : https://docs.ollama.com/api/openai-compatibility
- [LM1] LM Studio, Structured output : https://lmstudio.ai/docs/developer/openai-compat/structured-output
- [C1] Xiong et al., « Can LLMs Express Their Uncertainty? » : https://arxiv.org/abs/2306.13063
- [C2] Tian et al., « Just Ask for Calibration » : https://arxiv.org/abs/2305.14975
- [C3] OpenAI Cookbook, Using logprobs : https://developers.openai.com/cookbook/examples/using_logprobs
