import Anthropic from "@anthropic-ai/sdk";
import type { DecisionRequest, ModelListing, Usage } from "@mail-sorter/core";
import OpenAI from "openai";
import { z } from "zod";

export type ProviderKind = "openai-compatible" | "anthropic";
export type ProviderConnection = { kind: ProviderKind; baseUrl?: string; apiKey: string };

/** Les deux seuls adaptateurs LLM : SDK officiel openai (URL configurable) et SDK officiel Anthropic. */
export type CallResult = { ok: true; latencyMs: number } | { ok: false; error: string };

export interface ProviderClient {
  listModels(): Promise<ModelListing[]>;
  /** Appel minimal pour vérifier la connexion et la clé. */
  testCall(model: string): Promise<CallResult>;
  /** Vérifie qu'un modèle sait répondre en JSON conforme à un schéma : condition pour être un modèle de décision. */
  testStructuredOutput(model: string): Promise<CallResult>;
  /** Appel de décision : renvoie l'objet JSON brut produit par le modèle (validé ensuite côté domaine). */
  decide(model: string, request: DecisionRequest): Promise<RawDecision>;
}

/** `transient` : surcharge ou réseau (réessayer plus tard, sans compter d'essai) ; sinon erreur définitive. */
export type RawDecision =
  | { ok: true; raw: unknown; latencyMs: number; usage?: Usage }
  | { ok: false; error: string; transient: boolean; retryAfterMs?: number };

function isTransient(e: unknown): boolean {
  const status = (e as { status?: number }).status;
  return status === undefined || status === 408 || status === 409 || status === 429 || status >= 500;
}

function retryAfterMs(e: unknown): number | undefined {
  const headers = (e as { headers?: { get?: (name: string) => string | null } & Record<string, unknown> })
    .headers;
  // Les SDK exposent un objet Headers (d'une autre classe que celle du runtime) : on teste la méthode, pas la classe.
  const raw =
    typeof headers?.get === "function"
      ? headers.get("retry-after")
      : (headers?.["retry-after"] as string | undefined);
  if (!raw) return undefined;
  const seconds = Number(raw);
  if (Number.isFinite(seconds)) return seconds * 1000;
  const at = Date.parse(raw);
  return Number.isNaN(at) ? undefined : Math.max(0, at - Date.now());
}

async function rawCall(
  baseUrl: string | undefined,
  call: () => Promise<{ raw: unknown; usage?: Usage }>,
): Promise<RawDecision> {
  const start = performance.now();
  try {
    const { raw, usage } = await call();
    return { ok: true, raw, latencyMs: Math.round(performance.now() - start), ...(usage ? { usage } : {}) };
  } catch (e) {
    const after = retryAfterMs(e);
    return {
      ok: false,
      error: describeError(e, baseUrl),
      transient: isTransient(e),
      ...(after === undefined ? {} : { retryAfterMs: after }),
    };
  }
}

const PROBE_SCHEMA = z.object({ categorie: z.string(), confiance: z.number().min(0).max(1) });
const PROBE_JSON_SCHEMA = {
  type: "object",
  properties: { categorie: { type: "string" }, confiance: { type: "number" } },
  required: ["categorie", "confiance"],
  additionalProperties: false,
};
const PROBE_PROMPT =
  "Classe cet email dans une catégorie et donne ta confiance entre 0 et 1. Email : « Votre facture EDF de décembre est disponible ».";
export const NOT_STRUCTURED =
  "Le modèle ne renvoie pas de sortie structurée conforme : il ne peut pas servir de modèle de décision.";

class NotStructuredError extends Error {}

/** Traduit une erreur de SDK (OpenAI ou Anthropic) en message lisible pour l'administrateur. */
function describeError(e: unknown, baseUrl: string | undefined): string {
  const status = (e as { status?: number }).status;
  if (status === 401 || status === 403) return `Clé refusée par le Fournisseur (${status}).`;
  if (status === 404) return "Modèle ou adresse introuvable chez le Fournisseur (404).";
  if (status === 429) return "Le Fournisseur limite le débit (429) : réessayez plus tard.";
  if (typeof status === "number") return `Le Fournisseur a répondu par une erreur ${status}.`;
  if (e instanceof NotStructuredError) return NOT_STRUCTURED;
  return `Fournisseur injoignable à l'adresse ${baseUrl ?? "par défaut"}.`;
}

async function timed(baseUrl: string | undefined, call: () => Promise<unknown>): Promise<CallResult> {
  const start = performance.now();
  try {
    await call();
    return { ok: true, latencyMs: Math.round(performance.now() - start) };
  } catch (e) {
    return { ok: false, error: describeError(e, baseUrl) };
  }
}

type RawModel = {
  id: string;
  architecture?: { input_modalities?: string[]; output_modalities?: string[] };
  supported_parameters?: string[];
};

function toListing(raw: RawModel): ModelListing {
  if (raw.architecture && raw.supported_parameters) {
    return {
      source: "openrouter",
      id: raw.id,
      inputModalities: raw.architecture.input_modalities ?? [],
      outputModalities: raw.architecture.output_modalities ?? [],
      supportedParameters: raw.supported_parameters,
    };
  }
  return { source: "openai-compatible", id: raw.id };
}

class OpenAiCompatibleClient implements ProviderClient {
  private readonly sdk: OpenAI;
  constructor(private readonly conn: ProviderConnection) {
    this.sdk = new OpenAI({ apiKey: conn.apiKey, baseURL: conn.baseUrl, maxRetries: 0 });
  }
  testCall(model: string): Promise<CallResult> {
    return timed(this.conn.baseUrl, () =>
      this.sdk.chat.completions.create({ model, max_tokens: 1, messages: [{ role: "user", content: "ok" }] }),
    );
  }
  decide(model: string, request: DecisionRequest): Promise<RawDecision> {
    return rawCall(this.conn.baseUrl, async () => {
      const res = await this.sdk.chat.completions.create({
        model,
        ...(request.temperature === null ? {} : { temperature: request.temperature }),
        messages: [
          { role: "system", content: request.system },
          { role: "user", content: request.user },
        ],
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "decision",
            strict: true,
            schema: request.schema as unknown as Record<string, unknown>,
          },
        },
      });
      // OpenRouter ajoute le coût réel de l'appel dans `usage.cost` (en dollars).
      const u = res.usage as (typeof res.usage & { cost?: number }) | undefined;
      const usage: Usage | undefined = u
        ? {
            inputTokens: u.prompt_tokens ?? 0,
            outputTokens: u.completion_tokens ?? 0,
            reportedCost: u.cost ?? null,
          }
        : undefined;
      let raw: unknown = null;
      try {
        raw = JSON.parse(res.choices[0]?.message.content ?? "");
      } catch {
        raw = null;
      }
      return { raw, usage };
    });
  }
  testStructuredOutput(model: string): Promise<CallResult> {
    return timed(this.conn.baseUrl, async () => {
      const res = await this.sdk.chat.completions.create({
        model,
        messages: [{ role: "user", content: PROBE_PROMPT }],
        response_format: {
          type: "json_schema",
          json_schema: { name: "decision", strict: true, schema: PROBE_JSON_SCHEMA },
        },
      });
      let parsed: unknown;
      try {
        parsed = JSON.parse(res.choices[0]?.message.content ?? "");
      } catch {
        throw new NotStructuredError();
      }
      if (!PROBE_SCHEMA.safeParse(parsed).success) throw new NotStructuredError();
    });
  }
  async listModels(): Promise<ModelListing[]> {
    const page = await this.sdk.models.list();
    return (page.data as unknown as RawModel[]).map(toListing);
  }
}

class AnthropicClient implements ProviderClient {
  private readonly sdk: Anthropic;
  constructor(private readonly conn: ProviderConnection) {
    this.sdk = new Anthropic({ apiKey: conn.apiKey, baseURL: conn.baseUrl, maxRetries: 0 });
  }
  testCall(model: string): Promise<CallResult> {
    return timed(this.conn.baseUrl, () =>
      this.sdk.messages.create({ model, max_tokens: 1, messages: [{ role: "user", content: "ok" }] }),
    );
  }
  /** Sortie structurée par appel d'outil forcé : l'entrée de l'outil est l'objet de décision. */
  decide(model: string, request: DecisionRequest): Promise<RawDecision> {
    return rawCall(this.conn.baseUrl, async () => {
      const res = await this.sdk.messages.create({
        model,
        max_tokens: 1024,
        ...(request.temperature === null ? {} : { temperature: request.temperature }),
        system: request.system,
        messages: [{ role: "user", content: request.user }],
        tools: [
          {
            name: "decision",
            description: "Enregistre les scores par Catégorie et la justification.",
            input_schema: request.schema as unknown as Anthropic.Tool.InputSchema,
          },
        ],
        tool_choice: { type: "tool", name: "decision" },
      });
      const block = res.content.find((b) => b.type === "tool_use");
      return {
        raw: block && "input" in block ? block.input : null,
        usage: { inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens },
      };
    });
  }
  /** Tous les modèles Claude sont des modèles de décision (classement « decision ») : un appel suffit. */
  testStructuredOutput(model: string): Promise<CallResult> {
    return this.testCall(model);
  }
  async listModels(): Promise<ModelListing[]> {
    const listings: ModelListing[] = [];
    for await (const m of this.sdk.models.list()) listings.push({ source: "anthropic", id: m.id });
    return listings;
  }
}

export function createProviderClient(conn: ProviderConnection): ProviderClient {
  return conn.kind === "anthropic" ? new AnthropicClient(conn) : new OpenAiCompatibleClient(conn);
}
