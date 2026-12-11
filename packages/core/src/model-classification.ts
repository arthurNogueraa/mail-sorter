/**
 * Seuls les modèles de décision peuvent servir à un Profil : texte vers texte,
 * avec sortie structurée (JSON) ou appel d'outils.
 */
export type ModelListing =
  | { source: "anthropic"; id: string }
  | {
      source: "openrouter";
      id: string;
      inputModalities: string[];
      outputModalities: string[];
      supportedParameters: string[];
    }
  /** Modèles de décision d'OpenRouter (API Decisions) ; indice de qualité « decision » s'il est publié. */
  | { source: "openrouter-decisions"; id: string; name: string | null; qualityIndex: number | null }
  /** OpenAI, Ollama, LM Studio… : la liste ne décrit pas les capacités. */
  | { source: "openai-compatible"; id: string };

export type ModelVerdict =
  | { verdict: "decision" }
  | { verdict: "excluded"; reason: string }
  /** Choisissable seulement après un test de sortie structurée réussi. */
  | { verdict: "needs-test" };

const EXCLUDED_NAMES: [RegExp, string][] = [
  [/embed/i, "modèle d'embedding"],
  [/whisper|transcribe|tts|speech|audio|realtime/i, "modèle audio"],
  [/dall-e|gpt-image|stable-diffusion|flux|imagen/i, "modèle d'image"],
  [/moderation/i, "modèle de modération"],
  [/rerank/i, "modèle de rerank"],
];

const STRUCTURED = ["structured_outputs", "response_format", "tools"];

export function classifyModel(model: ModelListing): ModelVerdict {
  switch (model.source) {
    case "anthropic":
    case "openrouter-decisions":
      return { verdict: "decision" };
    case "openrouter": {
      const textOnlyOut =
        model.outputModalities.length > 0 && model.outputModalities.every((m) => m === "text");
      if (!model.inputModalities.includes("text") || !textOnlyOut) {
        return { verdict: "excluded", reason: "ne produit pas seulement du texte" };
      }
      if (!model.supportedParameters.some((p) => STRUCTURED.includes(p))) {
        return { verdict: "excluded", reason: "pas de sortie structurée ni d'appel d'outils" };
      }
      return { verdict: "decision" };
    }
    case "openai-compatible": {
      const hit = EXCLUDED_NAMES.find(([re]) => re.test(model.id));
      return hit ? { verdict: "excluded", reason: hit[1] } : { verdict: "needs-test" };
    }
  }
}
