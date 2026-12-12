// Serveur MCP (Model Context Protocol, transport HTTP « streamable », réponses JSON sans flux) : un assistant
// comme Claude peut lister, lire, créer et modifier des Règles de tri (Profils) et les essayer sur une Boîte
// (Aperçu, sans rien déplacer). Aucun outil ne lit un secret, ne change le mode de tri ni ne supprime quoi
// que ce soit : ces actions restent dans l'application.
import {
  type CategoryDef,
  categoryPath,
  DEFAULT_INPUT_SETTINGS,
  DEFAULT_STRATEGY,
  PROFILE_TEMPLATES,
  type ProfileContent,
  profileFromTemplate,
} from "@mail-sorter/core";
import type { ImprovementService } from "../improvement/improvement-service";
import type { MailboxService } from "../mailboxes/mailbox-service";
import type { PreviewService } from "../passages/preview-service";
import type { ProfileService, SaveResult } from "../profiles/profile-service";
import type { ProviderService } from "../providers/provider-service";

export const MCP_PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"] as const;
const SERVER_INFO = { name: "mail-sorter", title: "mail-sorter : règles de tri des emails", version: "1" };

type JsonRpcRequest = {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
};
type JsonRpcResponse =
  | { jsonrpc: "2.0"; id: string | number | null; result: unknown }
  | { jsonrpc: "2.0"; id: string | number | null; error: { code: number; message: string } };

type Deps = {
  profiles: ProfileService;
  providers: ProviderService;
  mailboxes: MailboxService;
  previews: PreviewService;
  improvement: ImprovementService;
  /** Journal : outil appelé, succès, résumé. */
  log: (tool: string, ok: boolean, detail: string) => void;
};

type ToolResult = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
  structuredContent?: unknown;
};

const categorySchema = {
  type: "object",
  properties: {
    id: {
      type: "string",
      description: "Identifiant court et stable (minuscules, chiffres, « _ »), ex. pro_factures.",
    },
    name: { type: "string", description: "Nom affiché, ex. « Factures »." },
    description: {
      type: "string",
      description: "Ce qui appartient à la Catégorie, en une ou deux phrases : c'est ce que lit le modèle.",
    },
    parentId: { type: ["string", "null"], description: "Catégorie parente (sous-Catégorie), ou null." },
    target: {
      type: "object",
      description: 'Facultatif. { kind: "stay" } pour laisser l\'email en place (ex. « Important »).',
    },
  },
  required: ["id", "name", "description"],
} as const;

const TOOLS = [
  {
    name: "list_profiles",
    title: "Lister les règles de tri",
    description:
      "Liste les Profils (règles de tri) : identifiant, nom, version, modèle, Catégories (chemins).",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: "get_profile",
    title: "Lire une règle de tri",
    description: "Contenu complet d'un Profil : Catégories, consignes, seuil, modèle de décision.",
    inputSchema: { type: "object", properties: { id: { type: "integer" } }, required: ["id"] },
    annotations: { readOnlyHint: true },
  },
  {
    name: "list_templates",
    title: "Lister les modèles de règles",
    description: "Modèles de Profil prêts à l'emploi (Personnel, Indépendant…) avec leurs Catégories.",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: "list_decision_models",
    title: "Lister les modèles de décision",
    description:
      "Fournisseurs configurés et, pour chacun, les modèles de décision choisissables (le premier est recommandé). Aucune clé n'est renvoyée.",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: "list_mailboxes",
    title: "Lister les Boîtes",
    description:
      "Boîtes email reliées : identifiant, nom, mode de tri, Profil actif. Utile pour lancer un Aperçu.",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: "create_profile",
    title: "Créer une règle de tri",
    description:
      "Crée un Profil. Soit à partir d'un modèle (templateId), soit avec ses propres Catégories. Le Profil n'est relié à aucune Boîte : l'utilisateur l'active lui-même dans l'application.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        providerId: { type: "integer", description: "Fournisseur (voir list_decision_models)." },
        model: {
          type: "string",
          description: "Modèle de décision choisissable (voir list_decision_models).",
        },
        templateId: { type: "string", description: "Facultatif : partir d'un modèle (voir list_templates)." },
        categories: { type: "array", items: categorySchema, description: "Catégories, si pas de modèle." },
        instructions: { type: "string", description: "Consignes libres pour le modèle (facultatif)." },
        threshold: {
          type: "number",
          minimum: 0,
          maximum: 1,
          description: "Seuil de confiance (défaut 0,6).",
        },
      },
      required: ["name", "providerId", "model"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "update_profile",
    title: "Modifier une règle de tri",
    description:
      "Crée une nouvelle Version d'un Profil en remplaçant les champs donnés (Catégories, consignes, seuil, modèle). L'ancienne Version reste restaurable dans l'application.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "integer" },
        name: { type: "string" },
        categories: { type: "array", items: categorySchema },
        instructions: { type: "string" },
        threshold: { type: "number", minimum: 0, maximum: 1 },
        providerId: { type: "integer" },
        model: { type: "string" },
      },
      required: ["id"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "preview_profile",
    title: "Essayer une règle de tri",
    description:
      "Classe les derniers emails d'une Boîte avec un Profil, sans rien déplacer ni enregistrer. Chaque email est un appel au modèle (compté dans les coûts) : 10 au plus.",
    inputSchema: {
      type: "object",
      properties: {
        mailboxId: { type: "integer" },
        profileId: { type: "integer" },
        limit: { type: "integer", minimum: 1, maximum: 10, description: "Défaut 5." },
      },
      required: ["mailboxId", "profileId"],
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: "get_improvement",
    title: "Lire les pistes d'amélioration",
    description:
      "Pour chaque Profil qui a trié ces 30 derniers jours : emails triés, Corrections de l'utilisateur, Annulations, emails laissés « À vérifier », taux d'erreur, Corrections les plus fréquentes (Catégorie choisie → Catégorie voulue, null = laisser dans la boîte) et conseils. Point de départ pour proposer une nouvelle Version avec update_profile.",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true },
  },
] as const;

const text = (value: unknown, isError = false): ToolResult => ({
  content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }],
  ...(isError ? { isError } : { structuredContent: typeof value === "string" ? undefined : value }),
});

const saveResult = (r: SaveResult): ToolResult =>
  r.ok
    ? text({ id: r.profile.id, name: r.profile.name, version: r.profile.version.number })
    : text(`Refusé : ${"errors" in r ? r.errors.join(" ; ") : r.error}`, true);

export class McpServer {
  constructor(private readonly d: Deps) {}

  /** Traite un message JSON-RPC (ou un lot). Renvoie null pour une notification (pas de réponse). */
  async handle(message: unknown): Promise<JsonRpcResponse | JsonRpcResponse[] | null> {
    if (Array.isArray(message)) {
      const out = (await Promise.all(message.map((m) => this.one(m)))).filter((r) => r !== null);
      return out.length ? (out as JsonRpcResponse[]) : null;
    }
    return this.one(message);
  }

  private async one(raw: unknown): Promise<JsonRpcResponse | null> {
    const m = raw as Partial<JsonRpcRequest>;
    if (!m || m.jsonrpc !== "2.0" || typeof m.method !== "string")
      return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Requête JSON-RPC invalide." } };
    // Notification (pas d'identifiant) : rien à répondre.
    if (m.id === undefined) return null;
    const id = m.id;
    const ok = (result: unknown): JsonRpcResponse => ({ jsonrpc: "2.0", id, result });
    switch (m.method) {
      case "initialize": {
        const asked = String(m.params?.protocolVersion ?? "");
        const version = (MCP_PROTOCOL_VERSIONS as readonly string[]).includes(asked)
          ? asked
          : MCP_PROTOCOL_VERSIONS[0];
        return ok({
          protocolVersion: version,
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
          instructions:
            "Outils pour concevoir les règles de tri (Profils) de mail-sorter. Une Catégorie = un dossier où ranger des emails ; sa description dit au modèle ce qui lui appartient. Étapes conseillées : list_decision_models, list_templates ou list_profiles (get_improvement pour savoir où un Profil se trompe), puis create_profile / update_profile, puis preview_profile pour essayer sur une Boîte. L'activation d'un Profil sur une Boîte et le mode de tri restent du ressort de l'utilisateur, dans l'application.",
        });
      }
      case "ping":
        return ok({});
      case "tools/list":
        return ok({ tools: TOOLS });
      case "tools/call": {
        const name = String(m.params?.name ?? "");
        const args = (m.params?.arguments ?? {}) as Record<string, unknown>;
        if (!TOOLS.some((t) => t.name === name))
          return { jsonrpc: "2.0", id, error: { code: -32602, message: `Outil inconnu : ${name}` } };
        const result = await this.call(name, args).catch(
          (e: unknown): ToolResult => text(`Erreur : ${e instanceof Error ? e.message : String(e)}`, true),
        );
        this.d.log(name, !result.isError, summarize(name, args, result));
        return ok(result);
      }
      default:
        return { jsonrpc: "2.0", id, error: { code: -32601, message: `Méthode inconnue : ${m.method}` } };
    }
  }

  private async call(name: string, a: Record<string, unknown>): Promise<ToolResult> {
    const { profiles, providers, mailboxes, previews } = this.d;
    const int = (k: string) => (typeof a[k] === "number" ? Math.trunc(a[k] as number) : Number.NaN);
    switch (name) {
      case "get_improvement":
        return text(this.d.improvement.list());
      case "list_profiles":
        return text(
          profiles.list().map((p) => ({
            id: p.id,
            name: p.name,
            version: p.version.number,
            model: p.version.content.model,
            categories: p.version.content.categories.map((c) =>
              categoryPath(p.version.content.categories, c.id),
            ),
          })),
        );
      case "get_profile": {
        const p = profiles.get(int("id"));
        if (!p) return text("Profil introuvable.", true);
        const { pinnedExamples: _examples, ...content } = p.version.content;
        return text({ id: p.id, name: p.name, version: p.version.number, content });
      }
      case "list_templates":
        return text(
          PROFILE_TEMPLATES.map((t) => ({
            id: t.id,
            name: t.name,
            description: t.description,
            categories: t.categories,
          })),
        );
      case "list_decision_models": {
        const out = [];
        for (const p of providers.list()) {
          const models = ((await providers.models(p.id)) ?? []).filter((m) => m.selectable);
          out.push({
            providerId: p.id,
            name: p.name,
            kind: p.kind,
            models: models
              .slice(0, 15)
              .map((m) => ({ id: m.id, name: m.name ?? null, recommended: Boolean(m.recommended) })),
          });
        }
        return text(out);
      }
      case "list_mailboxes":
        return text(
          mailboxes
            .list()
            .map((m) => ({ id: m.id, name: m.name, mode: m.mode, profile: m.profile, active: m.active })),
        );
      case "create_profile": {
        const providerId = int("providerId");
        const model = String(a.model ?? "");
        const templateId = typeof a.templateId === "string" ? a.templateId : null;
        let content: ProfileContent;
        if (templateId) {
          if (!PROFILE_TEMPLATES.some((t) => t.id === templateId))
            return text("Modèle de Profil inconnu.", true);
          content = profileFromTemplate(templateId, { providerId, model });
        } else {
          if (!Array.isArray(a.categories) || a.categories.length === 0)
            return text("Donnez des Catégories, ou un templateId.", true);
          content = {
            providerId,
            model,
            fallback: null,
            temperature: 0,
            input: DEFAULT_INPUT_SETTINGS,
            instructions: "",
            masking: false,
            threshold: 0.6,
            strategy: DEFAULT_STRATEGY,
            categories: normalizeCategories(a.categories),
          };
        }
        if (typeof a.instructions === "string") content.instructions = a.instructions;
        if (typeof a.threshold === "number") content.threshold = a.threshold;
        return saveResult(await profiles.create(String(a.name ?? "").trim(), content));
      }
      case "update_profile": {
        const p = profiles.get(int("id"));
        if (!p) return text("Profil introuvable.", true);
        const content: ProfileContent = { ...p.version.content };
        if (Array.isArray(a.categories)) content.categories = normalizeCategories(a.categories);
        if (typeof a.instructions === "string") content.instructions = a.instructions;
        if (typeof a.threshold === "number") content.threshold = a.threshold;
        if (typeof a.providerId === "number") content.providerId = int("providerId");
        if (typeof a.model === "string") content.model = a.model;
        const name = typeof a.name === "string" && a.name.trim() ? a.name.trim() : p.name;
        return saveResult(await profiles.update(p.id, name, content));
      }
      case "preview_profile": {
        const limit = Math.max(1, Math.min(10, Number.isNaN(int("limit")) ? 5 : int("limit")));
        const r = await previews.preview(int("mailboxId"), int("profileId"), limit);
        if (!r.ok) return text(`Aperçu impossible : ${r.error}`, true);
        return text({
          folder: r.folder,
          items: r.items.map((i) => ({
            subject: i.subject,
            from: i.from,
            categories: i.categories,
            destination:
              i.action?.kind === "move"
                ? i.action.folder.join("/")
                : i.action?.kind === "stay"
                  ? i.action.reason === "uncertain"
                    ? "à vérifier (sous le seuil)"
                    : "reste en place"
                  : null,
            why: i.justification,
            error: i.error,
          })),
        });
      }
    }
    return text("Outil inconnu.", true);
  }
}

/** Catégories reçues d'un assistant : champs attendus seulement, parent absent → racine. */
function normalizeCategories(raw: unknown[]): CategoryDef[] {
  return raw.map((r) => {
    const c = r as Record<string, unknown>;
    const target = c.target as { kind?: unknown } | undefined;
    return {
      id: String(c.id ?? ""),
      name: String(c.name ?? ""),
      description: String(c.description ?? ""),
      parentId: typeof c.parentId === "string" && c.parentId ? c.parentId : null,
      ...(target?.kind === "stay" ? { target: { kind: "stay" as const } } : {}),
    };
  });
}

function summarize(name: string, args: Record<string, unknown>, r: ToolResult): string {
  const first = r.content[0]?.text ?? "";
  if (r.isError) return first.slice(0, 200);
  if (name === "create_profile" || name === "update_profile") return first.replace(/\s+/g, " ").slice(0, 200);
  if (name === "preview_profile") return `Boîte ${args.mailboxId}, Profil ${args.profileId}`;
  return "";
}
