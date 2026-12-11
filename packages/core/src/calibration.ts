/** Grille de seuils par défaut : 0,05 à 0,95 par pas de 0,05. */
export const THRESHOLD_GRID = Array.from({ length: 19 }, (_, i) => Math.round((i + 1) * 5) / 100);
/** Précision visée pour le seuil proposé. */
export const TARGET_PRECISION = 0.9;

export type CalibrationRow = { threshold: number; precision: number; recall: number; predicted: number };

/**
 * Précision et rappel d'une Catégorie selon le seuil de confiance, à partir des scores bruts du modèle.
 * Seuil proposé : le plus petit qui donne une précision ≥ 90 % (le meilleur rappel à précision tenue).
 */
export function calibrationTable(
  scores: Record<string, number>[],
  gold: string[][],
  categoryId: string,
  grid: number[] = THRESHOLD_GRID,
): { rows: CalibrationRow[]; support: number; proposed: number | null } {
  const support = gold.filter((g) => g.includes(categoryId)).length;
  const rows = grid.map((threshold) => {
    let tp = 0;
    let predicted = 0;
    scores.forEach((s, i) => {
      if ((s[categoryId] ?? 0) >= threshold) {
        predicted++;
        if (gold[i]?.includes(categoryId)) tp++;
      }
    });
    return {
      threshold,
      precision: predicted ? tp / predicted : 0,
      recall: support ? tp / support : 0,
      predicted,
    };
  });
  const proposed = rows.find((r) => r.predicted > 0 && r.precision >= TARGET_PRECISION)?.threshold ?? null;
  return { rows, support, proposed };
}

/** Vote majoritaire sur K passes (1 = juste) ; égalité comptée fausse, par prudence. */
export function majority(passes: number[]): number {
  return passes.reduce((a, b) => a + b, 0) * 2 > passes.length ? 1 : 0;
}

/** Part des emails dont toutes les passes donnent la même réponse. */
export function stability(answersPerEmail: string[][]): number {
  if (answersPerEmail.length === 0) return 1;
  return answersPerEmail.filter((a) => a.every((x) => x === a[0])).length / answersPerEmail.length;
}
