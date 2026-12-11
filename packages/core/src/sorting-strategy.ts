import { getDomain } from "tldts";
import type { EmailMessage } from "./email-input";
import type { CategoryDef, CategoryTarget, ProfileContent } from "./profile";

/** Action calculée : déplacer vers un dossier (segments, le séparateur dépend de la Boîte) ou rester en place. */
export type Action = { kind: "move"; folder: string[] } | { kind: "stay"; reason: "category" | "uncertain" };

/** Nettoie un segment de dossier : pas de « / » ni « \\ », pas d'espaces ou de points aux extrémités. */
export function cleanSegment(s: string): string {
  return s
    .replace(/\s*[/\\]\s*/g, " - ")
    .replace(/[*%]/g, "")
    .split("")
    .filter((ch) => ch.charCodeAt(0) >= 32)
    .join("")
    .replace(/^[\s.]+|[\s.]+$/g, "")
    .trim();
}

/** Gabarit effectif : propre, sinon celui de l'ancêtre le plus proche, sinon le gabarit par défaut. */
function effectiveTarget(profile: ProfileContent, id: string): CategoryTarget {
  const byId = new Map<string, CategoryDef>(profile.categories.map((c) => [c.id, c]));
  for (let c = byId.get(id); c; c = c.parentId ? byId.get(c.parentId) : undefined) {
    if (c.target) return c.target;
  }
  return { kind: "template", template: profile.strategy.defaultTemplate };
}

function categorySegments(profile: ProfileContent, id: string): string[] {
  const byId = new Map(profile.categories.map((c) => [c.id, c]));
  const names: string[] = [];
  for (let c = byId.get(id); c; c = c.parentId ? byId.get(c.parentId) : undefined) names.unshift(c.name);
  return names;
}

export function senderDomain(address: string, aliases: Record<string, string>): string {
  const host = address.split("@").pop()?.toLowerCase() ?? "";
  const registered = getDomain(host) ?? host;
  return aliases[registered] ?? registered;
}

/** Applique un gabarit : chaque « / » sépare un segment ; {categorie} peut produire plusieurs segments. */
export function renderTemplate(
  template: string,
  profile: ProfileContent,
  categoryId: string | null,
  email: EmailMessage,
): string[] {
  const date = new Date(email.date);
  const values: Record<string, string> = {
    domaine: senderDomain(email.from.address, profile.strategy.domainAliases),
    expediteur: email.from.name?.trim() || email.from.address,
    annee: Number.isNaN(date.getTime()) ? "" : String(date.getUTCFullYear()),
    mois: Number.isNaN(date.getTime()) ? "" : String(date.getUTCMonth() + 1).padStart(2, "0"),
  };
  const segments: string[] = [];
  for (const part of template.split("/")) {
    if (part.trim() === "{categorie}" && categoryId) {
      segments.push(...categorySegments(profile, categoryId).map(cleanSegment));
      continue;
    }
    const rendered = part.replace(/\{(\w+)\}/g, (m, name: string) =>
      name === "categorie" && categoryId
        ? categorySegments(profile, categoryId).join(" - ")
        : (values[name] ?? m),
    );
    segments.push(cleanSegment(rendered));
  }
  return segments.filter((s) => s.length > 0);
}

/**
 * Calcule l'Action d'un email : la première Catégorie retenue (ordre de l'arbre) décide ;
 * sans Catégorie, dossier de repli ou rien. Le Dossier racine de la Boîte préfixe tout déplacement.
 */
export function computeAction(
  profile: ProfileContent,
  retained: string[],
  email: EmailMessage,
  rootFolder: string | null,
): Action {
  const root = rootFolder ? rootFolder.split("/").map(cleanSegment).filter(Boolean) : [];
  const first = profile.categories.find((c) => retained.includes(c.id));
  if (!first) {
    const fallback = profile.strategy.fallbackFolder;
    return fallback
      ? { kind: "move", folder: [...root, ...renderTemplate(fallback, profile, null, email)] }
      : { kind: "stay", reason: "uncertain" };
  }
  const target = effectiveTarget(profile, first.id);
  if (target.kind === "stay") return { kind: "stay", reason: "category" };
  return { kind: "move", folder: [...root, ...renderTemplate(target.template, profile, first.id, email)] };
}
