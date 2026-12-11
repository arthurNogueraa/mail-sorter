import { z } from "zod";
import type { InputSettings } from "./email-input";

/** Catégorie : l'ordre dans la liste est l'ordre de l'arbre, donc la priorité. */
export type CategoryDef = {
  /** Identifiant stable, `[a-z0-9_]+` (accepté par tous les schémas de sortie). */
  id: string;
  name: string;
  description: string;
  parentId: string | null;
  /** Seuil propre à la Catégorie ; sinon le seuil global du Profil. */
  threshold?: number;
  /** Gabarit de chemin propre, ou « rester en place » ; absent = hérité de l'ancêtre le plus proche. */
  target?: CategoryTarget;
};

export type CategoryTarget = { kind: "template"; template: string } | { kind: "stay" };

/** Stratégie de rangement : transforme les Catégories retenues en Action. */
export type SortingStrategy = {
  /** Gabarit utilisé quand aucune Catégorie de la branche n'en définit. */
  defaultTemplate: string;
  /** Dossier où vont les emails sans Catégorie retenue ; null = ils restent en place. */
  fallbackFolder: string | null;
  /** Alias de domaines : domaine enregistré → domaine affiché (ex. edf.com → edf.fr). */
  domainAliases: Record<string, string>;
};

export const DEFAULT_STRATEGY: SortingStrategy = {
  defaultTemplate: "{categorie}/{domaine}",
  fallbackFolder: null,
  domainAliases: {},
};

export type ModelRef = { providerId: number; model: string };

/** Contenu d'une Version de Profil (immuable une fois enregistrée). */
export type ProfileContent = ModelRef & {
  fallback: ModelRef | null;
  temperature: number | null;
  input: InputSettings;
  instructions: string;
  masking: boolean;
  threshold: number;
  categories: CategoryDef[];
  strategy: SortingStrategy;
  /**
   * Exemples épinglés : emails étiquetés montrés au modèle comme modèles de réponse. Copiés dans la
   * Version (immuable), avec l'identifiant de l'email du Jeu de données d'origine s'il est connu.
   */
  pinnedExamples?: PinnedExample[];
};

export type PinnedExample = {
  sourceId?: number | null;
  /** Correction faite depuis l'Activité (« Ranger ailleurs ») : décision d'origine. */
  decisionId?: number | null;
  email: { from: string; subject: string; date: string; text: string };
  labels: string[];
};

/** Variables utilisables dans un Gabarit de chemin. */
export const KNOWN_VARIABLES = ["categorie", "domaine", "expediteur", "annee", "mois"] as const;

export function categoryPath(categories: CategoryDef[], id: string): string {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const names: string[] = [];
  for (let c = byId.get(id); c; c = c.parentId ? byId.get(c.parentId) : undefined) names.unshift(c.name);
  return names.join(" > ");
}

/** Liste des problèmes d'un Profil (vide si valide). */
export function validateProfile(p: ProfileContent): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  if (p.categories.length === 0) errors.push("Le Profil doit avoir au moins une Catégorie.");
  for (const c of p.categories) {
    if (!/^[a-z0-9_]+$/.test(c.id))
      errors.push(`Identifiant de Catégorie invalide : « ${c.id} » (a-z, 0-9, _).`);
    if (ids.has(c.id)) errors.push(`Identifiant de Catégorie en double : « ${c.id} ».`);
    ids.add(c.id);
    if (c.threshold !== undefined && (c.threshold < 0 || c.threshold > 1)) {
      errors.push(`Seuil hors de 0–1 pour « ${c.name} ».`);
    }
  }
  for (const c of p.categories) {
    if (c.parentId && !ids.has(c.parentId))
      errors.push(`Parent inconnu pour « ${c.name} » : « ${c.parentId} ».`);
  }
  if (p.threshold < 0 || p.threshold > 1) errors.push("Le seuil global doit être entre 0 et 1.");
  if (p.temperature !== null && (p.temperature < 0 || p.temperature > 2))
    errors.push("Température hors de 0–2.");
  if (p.input.bodyMaxChars < 100) errors.push("Le corps doit garder au moins 100 caractères.");
  const checkTemplate = (template: string, where: string) => {
    if (!template.trim()) return errors.push(`Gabarit de chemin vide (${where}).`);
    for (const [, name] of template.matchAll(/\{(\w+)\}/g)) {
      if (!(KNOWN_VARIABLES as readonly string[]).includes(name ?? "")) {
        errors.push(
          `Variable inconnue {${name}} (${where}). Variables possibles : ${KNOWN_VARIABLES.map((v) => `{${v}}`).join(", ")}.`,
        );
      }
    }
  };
  for (const c of p.categories) {
    if (c.target?.kind === "template") checkTemplate(c.target.template, `Catégorie « ${c.name} »`);
  }
  (p.pinnedExamples ?? []).forEach((ex, i) => {
    for (const l of ex.labels) {
      if (!ids.has(l)) errors.push(`Exemple épinglé ${i + 1} : Catégorie inconnue « ${l} ».`);
    }
  });
  checkTemplate(p.strategy.defaultTemplate, "gabarit par défaut");
  if (p.strategy.fallbackFolder !== null) checkTemplate(p.strategy.fallbackFolder, "dossier de repli");
  return errors;
}

const modelRef = z.object({ providerId: z.number().int().positive(), model: z.string().min(1) });

/** Forme attendue d'un contenu de Profil (contrôle structurel, avant `validateProfile`). */
export const profileContentSchema = modelRef.extend({
  fallback: modelRef.nullable(),
  temperature: z.number().nullable(),
  input: z.object({
    sender: z.boolean(),
    recipients: z.boolean(),
    subject: z.boolean(),
    date: z.boolean(),
    body: z.boolean(),
    attachments: z.boolean(),
    listHeaders: z.boolean(),
    bodyMaxChars: z.number().int(),
  }),
  instructions: z.string(),
  masking: z.boolean(),
  threshold: z.number(),
  categories: z.array(
    z.object({
      id: z.string(),
      name: z.string().min(1),
      description: z.string(),
      parentId: z.string().nullable(),
      threshold: z.number().optional(),
      target: z
        .discriminatedUnion("kind", [
          z.object({ kind: z.literal("template"), template: z.string() }),
          z.object({ kind: z.literal("stay") }),
        ])
        .optional(),
    }),
  ),
  pinnedExamples: z
    .array(
      z.object({
        sourceId: z.number().int().nullable().optional(),
        decisionId: z.number().int().nullable().optional(),
        email: z.object({ from: z.string(), subject: z.string(), date: z.string(), text: z.string() }),
        labels: z.array(z.string()),
      }),
    )
    .optional(),
  strategy: z
    .object({
      defaultTemplate: z.string(),
      fallbackFolder: z.string().nullable(),
      domainAliases: z.record(z.string(), z.string()),
    })
    .default(DEFAULT_STRATEGY),
});

/** Contrôle complet : forme puis règles. Renvoie le contenu typé ou la liste des problèmes. */
export function parseProfileContent(
  raw: unknown,
): { ok: true; content: ProfileContent } | { ok: false; errors: string[] } {
  const shaped = profileContentSchema.safeParse(raw);
  if (!shaped.success) {
    return {
      ok: false,
      errors: shaped.error.issues.map((i) => `${i.path.join(".") || "contenu"} : ${i.message}`),
    };
  }
  const errors = validateProfile(shaped.data);
  return errors.length ? { ok: false, errors } : { ok: true, content: shaped.data };
}
