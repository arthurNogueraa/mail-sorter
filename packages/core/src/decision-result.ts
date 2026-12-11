import { z } from "zod";
import type { ProfileContent } from "./profile";

export type Decision =
  | { ok: true; scores: Record<string, number>; justification: string; retained: string[] }
  | { ok: false; error: string };

const clamp = (n: number) => Math.min(1, Math.max(0, n));

/**
 * Valide la réponse brute du modèle puis applique seuils et règles de l'arbre :
 * une descendante retenue écarte ses ancêtres ; un parent n'est retenu seul qu'en repli. Ordre = ordre de l'arbre.
 */
export function interpretDecision(profile: ProfileContent, raw: unknown): Decision {
  const ids = profile.categories.map((c) => c.id);
  const shape = z
    .object({
      scores: z.object(Object.fromEntries(ids.map((id) => [id, z.number()]))).strict(),
      justification: z.string(),
    })
    .strict();
  const parsed = shape.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: "Réponse du modèle non conforme au schéma de décision." };
  }
  const scores: Record<string, number> = {};
  for (const id of ids) scores[id] = clamp(parsed.data.scores[id] as number);

  const passing = new Set(
    profile.categories
      .filter((c) => (scores[c.id] ?? 0) >= (c.threshold ?? profile.threshold))
      .map((c) => c.id),
  );
  const parentOf = new Map(profile.categories.map((c) => [c.id, c.parentId]));
  const isAncestor = (ancestor: string, id: string): boolean => {
    for (let p = parentOf.get(id); p; p = parentOf.get(p)) if (p === ancestor) return true;
    return false;
  };
  const retained = profile.categories
    .filter((c) => passing.has(c.id))
    .filter((c) => ![...passing].some((other) => isAncestor(c.id, other)))
    .map((c) => c.id);
  return { ok: true, scores, justification: parsed.data.justification.trim(), retained };
}
