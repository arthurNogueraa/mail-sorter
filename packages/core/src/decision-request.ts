import { maskSensitive } from "./masking";
import { categoryPath, type ProfileContent } from "./profile";

export type DecisionSchema = {
  type: "object";
  properties: {
    scores: {
      type: "object";
      properties: Record<string, { type: "number"; description: string }>;
      required: string[];
      additionalProperties: false;
    };
    justification: { type: "string"; description: string };
  };
  required: ["scores", "justification"];
  additionalProperties: false;
};

export type DecisionRequest = {
  system: string;
  user: string;
  schema: DecisionSchema;
  temperature: number | null;
};

/** Construit le prompt et le schéma de sortie aplati d'une Version de Profil pour un email préparé. */
export function buildDecisionRequest(profile: ProfileContent, emailInput: string): DecisionRequest {
  const lines = profile.categories.map(
    (c) => `- ${c.id} : ${categoryPath(profile.categories, c.id)}. ${c.description}`,
  );
  const system = [
    "Tu es le moteur de tri d'une boîte mail. Tu ne fais qu'une chose : attribuer des Catégories à un email.",
    "Pour chaque Catégorie ci-dessous, donne un score entre 0 et 1 : ta confiance que l'email lui appartient.",
    "Règles :",
    "- Vise toujours la Catégorie la plus précise (une sous-Catégorie plutôt que son parent).",
    "- Ne donne un score élevé à un parent que si aucune de ses sous-Catégories ne convient.",
    "- Plusieurs Catégories peuvent avoir un score élevé si l'email relève de plusieurs.",
    "- La justification tient en une phrase.",
    "",
    "Catégories (identifiant : chemin. description) :",
    ...lines,
    ...(profile.instructions.trim() ? ["", "Consignes de l'utilisateur :", profile.instructions.trim()] : []),
  ].join("\n");

  const properties: DecisionSchema["properties"]["scores"]["properties"] = {};
  for (const c of profile.categories) {
    properties[c.id] = {
      type: "number",
      description: `${categoryPath(profile.categories, c.id)} : ${c.description}`,
    };
  }
  return {
    system,
    user: `Email à classer :\n\n${profile.masking ? maskSensitive(emailInput) : emailInput}`,
    temperature: profile.temperature,
    schema: {
      type: "object",
      properties: {
        scores: {
          type: "object",
          properties,
          required: profile.categories.map((c) => c.id),
          additionalProperties: false,
        },
        justification: { type: "string", description: "Une phrase qui explique la décision." },
      },
      required: ["scores", "justification"],
      additionalProperties: false,
    },
  };
}
