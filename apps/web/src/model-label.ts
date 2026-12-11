/** Libellé d'un modèle dans les listes : nom lisible, indice de qualité « decision » et recommandation s'ils sont connus. */
export function modelLabel(m: {
  id: string;
  name?: string | null;
  qualityIndex?: number | null;
  recommended?: boolean;
}): string {
  return [
    m.name || m.id,
    ...(typeof m.qualityIndex === "number" ? [`qualité ${Math.round(m.qualityIndex)}/100`] : []),
    ...(m.recommended ? ["recommandé"] : []),
  ].join(" · ");
}
