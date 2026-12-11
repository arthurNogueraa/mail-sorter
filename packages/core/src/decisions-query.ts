// Modèles de décision (API Decisions d'OpenRouter) : un email devient un « état », chaque Catégorie une
// question oui/non. La probabilité de « oui » sert de score : seuils, calibration, Banc d'essai et
// « À vérifier » fonctionnent comme avec les autres modèles. Ces modèles n'écrivent pas d'explication :
// l'application en rédige une à partir des scores.
import { maskSensitive } from "./masking";
import { categoryPath, type ProfileContent } from "./profile";

export type DecisionsQuestion = {
  type: "noul";
  instructions: string;
  criteria: { true: string; false: string };
};

export type DecisionsQuery = {
  state: { email: string; consignes?: string; exemples?: { email: string; categories: string[] }[] };
  questions: Record<string, DecisionsQuestion>;
  /** Clé de question (c1, c2…) → identifiant de Catégorie : les clés de l'API sont limitées à 64 caractères. */
  keys: Record<string, string>;
};

export function buildDecisionsQuery(profile: ProfileContent, emailInput: string): DecisionsQuery {
  const mask = (s: string) => (profile.masking ? maskSensitive(s) : s);
  const questions: Record<string, DecisionsQuestion> = {};
  const keys: Record<string, string> = {};
  profile.categories.forEach((c, i) => {
    const key = `c${i + 1}`;
    const path = categoryPath(profile.categories, c.id);
    keys[key] = c.id;
    questions[key] = {
      type: "noul",
      instructions: `L'email relève-t-il de la Catégorie « ${path} » ? ${c.description}`.trim(),
      criteria: {
        true: `L'email relève de « ${path} ».`,
        false: `L'email ne relève pas de « ${path} ».`,
      },
    };
  });
  const examples = (profile.pinnedExamples ?? []).map((ex) => ({
    email: mask(
      [
        `De : ${ex.email.from}`,
        `Sujet : ${ex.email.subject}`,
        ex.email.text.slice(0, profile.input.bodyMaxChars),
      ].join("\n"),
    ),
    categories: ex.labels.map((id) => categoryPath(profile.categories, id)),
  }));
  return {
    state: {
      email: mask(emailInput),
      ...(profile.instructions.trim() ? { consignes: profile.instructions.trim() } : {}),
      ...(examples.length ? { exemples: examples } : {}),
    },
    questions,
    keys,
  };
}

/** Réponses de l'API → scores par Catégorie. Une question refusée ou sans réponse compte pour 0 (« pas répondu »). */
export function scoresFromAnswers(
  keys: Record<string, string>,
  answers: Record<string, { noul?: number; refusal?: unknown } | undefined>,
): Record<string, number> {
  const scores: Record<string, number> = {};
  for (const [key, id] of Object.entries(keys)) {
    const p = answers[key]?.noul;
    scores[id] = typeof p === "number" && Number.isFinite(p) ? Math.min(1, Math.max(0, p)) : 0;
  }
  return scores;
}

const pct = (n: number) => `${Math.round(n * 100)} %`;

/** « Pourquoi » rédigé à partir des scores, pour les modèles qui ne donnent pas d'explication. */
export function explainScores(
  profile: ProfileContent,
  scores: Record<string, number>,
  retained: string[],
): string {
  const threshold = (id: string) =>
    profile.categories.find((c) => c.id === id)?.threshold ?? profile.threshold;
  const line = (id: string) =>
    `${categoryPath(profile.categories, id)} à ${pct(scores[id] ?? 0)} (seuil ${pct(threshold(id))})`;
  if (retained.length > 0) return `${retained.map(line).join(" ; ")}.`;
  const best = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
  return best
    ? `Aucune Catégorie n'atteint son seuil ; la plus proche : ${line(best[0])}.`
    : "Aucune Catégorie n'atteint son seuil.";
}
