import { z } from "zod";
import { maskSensitive } from "./masking";
import { type ProfileContent, profileContentSchema } from "./profile";

/** Version du format de fichier d'export. À incrémenter avec une migration à chaque changement incompatible. */
export const PROFILE_FORMAT_VERSION = 1;

const providerRef = z.object({
  name: z.string().min(1),
  type: z.enum(["openrouter-decisions", "openai-compatible", "anthropic"]),
});
const exampleSchema = z.object({
  email: z.object({ from: z.string(), subject: z.string(), date: z.string(), text: z.string() }),
  labels: z.array(z.string()),
});

/** Fichier d'export d'une Version de Profil : jamais de secret ni d'identifiant propre à une installation. */
export const profileExportSchema = profileContentSchema
  .omit({ providerId: true, model: true, fallback: true, pinnedExamples: true })
  .extend({
    formatVersion: z.literal(PROFILE_FORMAT_VERSION),
    kind: z.literal("mail-sorter-profile"),
    name: z.string().min(1),
    /** Numéro de la Version exportée, pour information. */
    sourceVersion: z.number().int().positive(),
    exportedAt: z.string(),
    provider: providerRef,
    model: z.string().min(1),
    fallback: z.object({ provider: providerRef, model: z.string().min(1) }).nullable(),
    /** Exemples épinglés : seulement leur nombre, sauf inclusion demandée à l'export. */
    pinnedExamples: z.object({ count: z.number().int().min(0), items: z.array(exampleSchema).optional() }),
  });
export type ProfileExport = z.infer<typeof profileExportSchema>;
export type ProviderRef = z.infer<typeof providerRef>;
type Migration = (doc: Record<string, unknown>) => Record<string, unknown>;

/** Migrations des anciens formats : la clé est le format de départ, le résultat est au format suivant. */
export const PROFILE_FORMAT_MIGRATIONS: Record<number, Migration> = {};

export function toProfileExport(
  content: ProfileContent,
  opts: {
    name: string;
    versionNumber: number;
    providerOf: (providerId: number) => ProviderRef;
    exportedAt: string;
    includeExamples?: boolean;
  },
): ProfileExport {
  const { providerId, model, fallback, pinnedExamples, ...rest } = content;
  const examples = pinnedExamples ?? [];
  const mask = (s: string) => (content.masking ? maskSensitive(s) : s);
  return {
    formatVersion: PROFILE_FORMAT_VERSION,
    kind: "mail-sorter-profile",
    name: opts.name,
    sourceVersion: opts.versionNumber,
    exportedAt: opts.exportedAt,
    provider: opts.providerOf(providerId),
    model,
    fallback: fallback ? { provider: opts.providerOf(fallback.providerId), model: fallback.model } : null,
    ...rest,
    pinnedExamples: opts.includeExamples
      ? {
          count: examples.length,
          // Masquage appliqué si le Profil l'active : le fichier peut circuler.
          items: examples.map((e) => ({
            labels: e.labels,
            email: {
              from: mask(e.email.from),
              subject: mask(e.email.subject),
              date: e.email.date,
              text: mask(e.email.text),
            },
          })),
        }
      : { count: examples.length },
  };
}

/** Lit un fichier d'export (déjà décodé du YAML ou du JSON) : migration des anciens formats, refus des plus récents. */
export function readProfileExport(
  raw: unknown,
  migrations: Record<number, Migration> = PROFILE_FORMAT_MIGRATIONS,
): { ok: true; doc: ProfileExport } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null || (raw as { kind?: unknown }).kind !== "mail-sorter-profile") {
    return { ok: false, error: "Ce fichier n'est pas un export de Profil mail-sorter." };
  }
  let doc = raw as Record<string, unknown>;
  const declared = doc.formatVersion;
  if (typeof declared !== "number" || !Number.isInteger(declared)) {
    return { ok: false, error: "Version de format absente ou invalide (formatVersion)." };
  }
  let version: number = declared;
  if (version > PROFILE_FORMAT_VERSION) {
    return {
      ok: false,
      error: `Ce fichier utilise le format ${version}, plus récent que celui de cette installation (${PROFILE_FORMAT_VERSION}) : mettez l'application à jour.`,
    };
  }
  while (version < PROFILE_FORMAT_VERSION) {
    const migrate = migrations[version];
    if (!migrate) return { ok: false, error: `Format ${version} trop ancien : aucune migration connue.` };
    doc = migrate(doc);
    const next = doc.formatVersion;
    // Une migration doit faire progresser le format, sinon on s'arrête (pas de boucle infinie).
    if (typeof next !== "number" || next <= version)
      return { ok: false, error: `Migration du format ${version} défaillante.` };
    version = next;
  }
  const parsed = profileExportSchema.safeParse(doc);
  if (!parsed.success) {
    return {
      ok: false,
      error: `Fichier invalide : ${parsed.error.issues.map((i) => `${i.path.join(".") || "fichier"} : ${i.message}`).join(" ; ")}`,
    };
  }
  return { ok: true, doc: parsed.data };
}

/** Contenu de Profil à partir d'un export, une fois les Fournisseurs associés à des Fournisseurs locaux. */
export function profileContentFromExport(
  doc: ProfileExport,
  local: { providerId: number; fallbackProviderId?: number | null },
): ProfileContent {
  const {
    formatVersion: _f,
    kind: _k,
    name: _n,
    sourceVersion: _s,
    exportedAt: _e,
    provider: _p,
    pinnedExamples: _x,
    model,
    fallback,
    ...rest
  } = doc;
  return {
    ...rest,
    // Exemples présents dans le fichier : ils redeviennent des Exemples épinglés (sans lien vers un Jeu de données).
    ...(doc.pinnedExamples.items?.length
      ? {
          pinnedExamples: doc.pinnedExamples.items.map((e) => ({
            sourceId: null,
            email: e.email,
            labels: e.labels,
          })),
        }
      : {}),
    providerId: local.providerId,
    model,
    fallback:
      fallback && local.fallbackProviderId
        ? { providerId: local.fallbackProviderId, model: fallback.model }
        : null,
  };
}

/** JSON Schema publié dans le dépôt (`docs/schemas/`), pour la validation et l'autocomplétion dans les éditeurs. */
export function profileExportJsonSchema(): Record<string, unknown> {
  return { title: "Export de Profil de décision mail-sorter", ...z.toJSONSchema(profileExportSchema) };
}
