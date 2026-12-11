/**
 * « 3 emails rangés » plutôt que « 3 email(s) rangé(s) ». En français, 0 et 1 prennent le singulier.
 * Le nombre est formaté à la française (espace fine insécable entre les milliers).
 */
export function count(n: number, singular: string, plural: string): string {
  return `${n.toLocaleString("fr-FR")} ${Math.abs(n) < 2 ? singular : plural}`;
}
