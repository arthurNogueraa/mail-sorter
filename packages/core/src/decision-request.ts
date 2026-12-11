import { buildDecisionsQuery, type DecisionsQuery } from "./decisions-query";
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
  /** Même demande, sous la forme attendue par les modèles de décision (API Decisions d'OpenRouter). */
  decisions: DecisionsQuery;
};

/** Exemples épinglés, présentés comme l'email à classer (même troncature, même masquage). */
function examplesSection(profile: ProfileContent): string[] {
  const examples = profile.pinnedExamples ?? [];
  if (examples.length === 0) return [];
  const mask = (s: string) => (profile.masking ? maskSensitive(s) : s);
  return [
    "",
    "Exemples déjà classés par l'utilisateur (à imiter) :",
    ...examples.flatMap((ex, i) => [
      "",
      `Exemple ${i + 1} :`,
      mask(`De : ${ex.email.from}`),
      mask(`Sujet : ${ex.email.subject}`),
      `Date : ${ex.email.date}`,
      mask(ex.email.text.slice(0, profile.input.bodyMaxChars)),
      `Catégories attendues : ${ex.labels.length ? ex.labels.join(", ") : "aucune"}`,
    ]),
  ];
}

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
    ...examplesSection(profile),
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
    decisions: buildDecisionsQuery(profile, emailInput),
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
