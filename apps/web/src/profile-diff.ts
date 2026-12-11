import type { InputSettings, ProfileContent } from "@mail-sorter/core";

/** Libellés [ajouté, retiré] de chaque champ d'entrée. */
const INPUT_LABELS: Record<keyof Omit<InputSettings, "bodyMaxChars">, [string, string]> = {
  sender: ["expéditeur ajouté", "expéditeur retiré"],
  recipients: ["destinataires ajoutés", "destinataires retirés"],
  subject: ["sujet ajouté", "sujet retiré"],
  date: ["date ajoutée", "date retirée"],
  body: ["corps ajouté", "corps retiré"],
  attachments: ["pièces jointes ajoutées", "pièces jointes retirées"],
  listHeaders: ["en-têtes de liste ajoutés", "en-têtes de liste retirés"],
};

const onOff = (b: boolean) => (b ? "activé" : "désactivé");

/** Comparaison simple de deux Versions, en phrases lisibles. */
export function diffProfiles(a: ProfileContent, b: ProfileContent): string[] {
  const out: string[] = [];
  if (a.providerId !== b.providerId || a.model !== b.model) out.push(`Modèle : ${a.model} → ${b.model}`);
  const fb = (p: ProfileContent) => (p.fallback ? p.fallback.model : "aucun");
  if (fb(a) !== fb(b)) out.push(`Modèle de repli : ${fb(a)} → ${fb(b)}`);
  if (a.temperature !== b.temperature)
    out.push(`Température : ${a.temperature ?? "défaut"} → ${b.temperature ?? "défaut"}`);
  if (a.threshold !== b.threshold) out.push(`Seuil global : ${a.threshold} → ${b.threshold}`);
  if (a.masking !== b.masking) out.push(`Masquage : ${onOff(a.masking)} → ${onOff(b.masking)}`);
  for (const [key, [added, removed]] of Object.entries(INPUT_LABELS) as [
    keyof typeof INPUT_LABELS,
    [string, string],
  ][]) {
    if (a.input[key] !== b.input[key]) out.push(`Entrée : ${b.input[key] ? added : removed}`);
  }
  if (a.input.bodyMaxChars !== b.input.bodyMaxChars) {
    out.push(`Longueur du corps : ${a.input.bodyMaxChars} → ${b.input.bodyMaxChars} caractères`);
  }
  if (a.instructions !== b.instructions) out.push("Consignes modifiées");
  if (JSON.stringify(a.strategy) !== JSON.stringify(b.strategy)) out.push("Stratégie de rangement modifiée");

  const before = new Map(a.categories.map((c) => [c.id, c]));
  const after = new Map(b.categories.map((c) => [c.id, c]));
  for (const c of b.categories) if (!before.has(c.id)) out.push(`Catégorie ajoutée : ${c.name}`);
  for (const c of a.categories) if (!after.has(c.id)) out.push(`Catégorie supprimée : ${c.name}`);
  for (const c of b.categories) {
    const old = before.get(c.id);
    if (!old) continue;
    if (old.name !== c.name) out.push(`Catégorie renommée : ${old.name} → ${c.name}`);
    if (old.description !== c.description) out.push(`Description modifiée : ${c.name}`);
    if (old.parentId !== c.parentId) out.push(`Catégorie déplacée : ${c.name}`);
    if (old.threshold !== c.threshold)
      out.push(`Seuil de ${c.name} : ${old.threshold ?? "global"} → ${c.threshold ?? "global"}`);
    if (JSON.stringify(old.target) !== JSON.stringify(c.target))
      out.push(`Gabarit de chemin modifié : ${c.name}`);
  }
  const common = (list: ProfileContent["categories"], other: Map<string, unknown>) =>
    list
      .filter((c) => other.has(c.id))
      .map((c) => c.id)
      .join(",");
  if (common(a.categories, after) !== common(b.categories, before)) out.push("Ordre des Catégories modifié");
  return out;
}
