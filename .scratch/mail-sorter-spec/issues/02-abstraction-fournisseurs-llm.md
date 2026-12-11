# Abstraction multi-fournisseurs LLM et sortie structurée

Type: research
Status: resolved
Blocked by: —

## Question

Quelles bibliothèques permettent d'appeler sans duplication des Fournisseurs OpenAI-compatibles (OpenAI, OpenRouter, Ollama, LM Studio…) et Anthropic (Claude), pour Python (ex. LiteLLM, SDK officiels), TypeScript (ex. Vercel AI SDK) et PHP (ex. Prism) ? Pour chacune : support d'une **sortie structurée** (JSON Schema, tool calling) adaptée à une classification multi-étiquettes avec score de confiance par Catégorie, remontée du coût et des tokens par appel, gestion des erreurs et des limites de débit, découverte des modèles disponibles (liste OpenRouter). Sortie : un comparatif sourcé, enregistré dans `research/02-abstraction-fournisseurs-llm.md`.

## Answer

Détail et sources : [research/02-abstraction-fournisseurs-llm.md](../research/02-abstraction-fournisseurs-llm.md).

- **Deux adaptateurs suffisent** : un OpenAI-compatible (`base_url` configurable, qui couvre OpenAI, OpenRouter, Ollama et LM Studio) et un **Anthropic natif**. La couche de compatibilité OpenAI d'Anthropic est à exclure en production : elle ignore `strict` et `logprobs`.
- **Par écosystème** :
  - Python : SDK officiels `openai` et `anthropic` avec validation Pydantic, LiteLLM en alternative lourde.
  - TypeScript : Vercel AI SDK. Sur les modèles sans structured outputs, il envoie `json_object` sans le schéma, donc il faut décrire le schéma dans le prompt.
  - PHP : Prism (exige Laravel 12 ou plus), sinon `openai-php` qui perd le champ `cost` d'OpenRouter.
- **Schéma portable** : une propriété par Catégorie, toutes requises, `additionalProperties: false`. La borne 0–1 se vérifie côté client.
- **Coût** : OpenRouter renvoie `usage.cost`. OpenAI et Anthropic ne donnent que des tokens, il faut donc une table de prix. La découverte des modèles se fait par un simple appel HTTP (`/models`, `/api/tags`).
- **Confiance** : la confiance déclarée par le modèle est biaisée (surconfiance). Il faut la calibrer par modèle et par Catégorie grâce au Banc d'essai. Les logprobs, absents chez Anthropic et Ollama, ne sont qu'un bonus.
- **À tester** : LiteLLM sur un modèle sans `json_schema`, Prism avec OpenRouter sans structured outputs, logprobs sur l'API native d'Ollama.
