import type { Database } from "bun:sqlite";
import { classifyModel, type ModelVerdict } from "@mail-sorter/core";
import type { Attribution, Budget, CostService } from "../costs/cost-service";
import type { SecretDescription, SecretVault } from "../secrets/secret-vault";
import {
  type CallResult,
  createProviderClient,
  type ProviderClient,
  type ProviderConnection,
  type ProviderKind,
} from "./provider-client";
import { defaultLimitsFor, RateLimiter, type RateLimits } from "./rate-limiter";

export type ProviderInput = { name: string; kind: ProviderKind; baseUrl?: string | null; apiKey: string };
export type ProviderPatch = {
  name?: string;
  baseUrl?: string | null;
  apiKey?: string;
  /** null = revenir aux valeurs par défaut. */
  limits?: RateLimits | null;
  /** Budget mensuel en dollars ; null = pas de budget. */
  monthlyBudget?: number | null;
};
/** Vue publique d'un Fournisseur : jamais de clé en clair. */
export type ProviderView = {
  id: number;
  name: string;
  kind: ProviderKind;
  baseUrl: string | null;
  apiKey: SecretDescription;
  /** Limites de débit effectives ; `custom` = réglées à la main. */
  limits: RateLimits & { custom: boolean };
  /** Budget du mois en cours (dépense calculée depuis le 1er, dans le fuseau réglé). */
  budget: Budget;
};
export type ModelOption = {
  id: string;
  selectable: boolean;
  verdict: "decision" | "needs-test";
  /** Modèles de décision OpenRouter : nom lisible, indice de qualité « decision » (0-100) s'il est publié. */
  name?: string | null;
  qualityIndex?: number | null;
  /** Le premier de la liste triée par qualité : proposé par défaut. */
  recommended?: boolean;
};

type Row = {
  id: number;
  name: string;
  kind: ProviderKind;
  base_url: string | null;
  rate_per_minute: number | null;
  rate_concurrency: number | null;
};

function limitsOf(r: Row): RateLimits & { custom: boolean } {
  const defaults = defaultLimitsFor(r.base_url);
  // `!= null` : la ligne renvoyée par une insertion peut ne pas contenir ces colonnes.
  const custom = r.rate_per_minute != null || r.rate_concurrency != null;
  return {
    perMinute: r.rate_per_minute ?? defaults.perMinute,
    concurrency: r.rate_concurrency ?? defaults.concurrency,
    custom,
  };
}
const keyRef = (id: number) => `provider:${id}:api-key`;

export class ProviderService {
  constructor(
    private readonly db: Database,
    private readonly vault: SecretVault,
    private readonly makeClient: (conn: ProviderConnection) => ProviderClient = createProviderClient,
    private readonly costs?: CostService,
  ) {}

  private row(id: number): Row | null {
    return this.db
      .query<Row, [number]>(
        "SELECT id, name, kind, base_url, rate_per_minute, rate_concurrency FROM providers WHERE id = ?",
      )
      .get(id);
  }

  private view(r: Row): ProviderView {
    return {
      id: r.id,
      name: r.name,
      kind: r.kind,
      baseUrl: r.base_url,
      apiKey: this.vault.describe(keyRef(r.id)),
      limits: limitsOf(r),
      budget: this.costs?.budget(r.id) ?? { monthly: null, spent: 0, state: "ok" },
    };
  }

  /**
   * Client SDK d'un Fournisseur enregistré (la clé reste interne au serveur). Chaque appel de décision
   * est compté (jetons et coût), imputé à la Boîte et au Profil donnés.
   */
  clientFor(id: number, who: Attribution = {}): ProviderClient {
    const r = this.row(id);
    if (!r) throw new Error(`Fournisseur ${id} introuvable.`);
    return this.client(r, who);
  }

  /** Un limiteur par Fournisseur, partagé par toutes les tâches de l'application (Passages, essais, Banc d'essai). */
  private readonly limiters = new Map<number, RateLimiter>();

  private limiter(r: Row): RateLimiter {
    const { perMinute, concurrency } = limitsOf(r);
    let l = this.limiters.get(r.id);
    if (!l) {
      l = new RateLimiter({ perMinute, concurrency });
      this.limiters.set(r.id, l);
    }
    l.limits = { perMinute, concurrency };
    return l;
  }

  private client(r: Row, who: Attribution = {}): ProviderClient {
    const inner = this.makeClient({
      kind: r.kind,
      baseUrl: r.base_url ?? undefined,
      apiKey: this.vault.reveal(keyRef(r.id)),
    });
    const limiter = this.limiter(r);
    // Tout appel au modèle passe par le limiteur ; la liste des modèles n'en est pas un.
    return {
      listModels: () => inner.listModels(),
      testCall: (model) => limiter.run(() => inner.testCall(model)),
      testStructuredOutput: (model) => limiter.run(() => inner.testStructuredOutput(model)),
      decide: async (model, request) => {
        const result = await limiter.run(() => inner.decide(model, request));
        if (result.ok && result.usage) this.costs?.record(r.id, model, result.usage, who);
        return result;
      },
    };
  }

  create(input: ProviderInput): ProviderView {
    return this.db.transaction(() => {
      const r = this.db
        .query<Row, [string, string, string | null, string]>(
          "INSERT INTO providers (name, kind, base_url, created_at) VALUES (?, ?, ?, ?) RETURNING id, name, kind, base_url",
        )
        .get(input.name, input.kind, input.baseUrl ?? null, new Date().toISOString());
      if (!r) throw new Error("création du Fournisseur impossible");
      this.vault.put(keyRef(r.id), input.apiKey, "api-key");
      return this.view(r);
    })();
  }

  list(): ProviderView[] {
    return this.db
      .query<Row, []>(
        "SELECT id, name, kind, base_url, rate_per_minute, rate_concurrency FROM providers ORDER BY name",
      )
      .all()
      .map((r) => this.view(r));
  }

  get(id: number): ProviderView | null {
    const r = this.row(id);
    return r ? this.view(r) : null;
  }

  update(id: number, patch: ProviderPatch): ProviderView | null {
    const r = this.row(id);
    if (!r) return null;
    this.db.transaction(() => {
      this.db.run("UPDATE providers SET name = ?, base_url = ? WHERE id = ?", [
        patch.name ?? r.name,
        patch.baseUrl === undefined ? r.base_url : patch.baseUrl,
        id,
      ]);
      if (patch.apiKey) this.vault.put(keyRef(id), patch.apiKey, "api-key");
      if (patch.monthlyBudget !== undefined) {
        this.db.run("UPDATE providers SET monthly_budget = ? WHERE id = ?", [patch.monthlyBudget, id]);
      }
      if (patch.limits !== undefined) {
        this.db.run("UPDATE providers SET rate_per_minute = ?, rate_concurrency = ? WHERE id = ?", [
          patch.limits?.perMinute ?? null,
          patch.limits?.concurrency ?? null,
          id,
        ]);
      }
    })();
    return this.get(id);
  }

  remove(id: number): boolean {
    return this.db.transaction(() => {
      const changes = this.db.run("DELETE FROM providers WHERE id = ?", [id]).changes;
      this.vault.remove(keyRef(id));
      return changes > 0;
    })();
  }

  async testCall(id: number, model: string): Promise<CallResult | null> {
    const r = this.row(id);
    return r ? this.client(r).testCall(model) : null;
  }

  /** Modèles proposables : décision, ou « à tester » (choisissable une fois validé). Les autres sont écartés. */
  async models(id: number): Promise<ModelOption[] | null> {
    const r = this.row(id);
    if (!r) return null;
    const validated = new Set(
      this.db
        .query<{ model_id: string }, [number]>("SELECT model_id FROM validated_models WHERE provider_id = ?")
        .all(id)
        .map((v) => v.model_id),
    );
    const options: ModelOption[] = [];
    for (const listing of await this.client(r).listModels()) {
      const v: ModelVerdict = classifyModel(listing);
      if (v.verdict === "excluded") continue;
      options.push({
        id: listing.id,
        verdict: v.verdict,
        selectable: v.verdict === "decision" || validated.has(listing.id),
        ...(listing.source === "openrouter-decisions"
          ? { name: listing.name, qualityIndex: listing.qualityIndex, recommended: options.length === 0 }
          : {}),
      });
    }
    // Modèles de décision OpenRouter : l'ordre du client (qualité, puis catalogue) est l'ordre proposé.
    return r.kind === "openrouter-decisions" ? options : options.sort((a, b) => a.id.localeCompare(b.id));
  }

  /** Test de sortie structurée ; en cas de succès, le modèle devient choisissable pour un Profil. */
  async validateModel(id: number, model: string): Promise<CallResult | null> {
    const r = this.row(id);
    if (!r) return null;
    const result = await this.client(r).testStructuredOutput(model);
    if (result.ok) {
      this.db.run(
        "INSERT OR REPLACE INTO validated_models (provider_id, model_id, validated_at) VALUES (?, ?, ?)",
        [id, model, new Date().toISOString()],
      );
    }
    return result;
  }

  /** Un modèle est choisissable s'il est de décision, ou « à tester » validé. Appelle le Fournisseur si besoin. */
  async isSelectable(id: number, model: string): Promise<{ ok: true } | { ok: false; reason: string }> {
    const r = this.row(id);
    if (!r) return { ok: false, reason: `Fournisseur ${id} introuvable.` };
    if (r.kind === "anthropic") return { ok: true };
    const validated = this.db
      .query("SELECT 1 FROM validated_models WHERE provider_id = ? AND model_id = ?")
      .get(id, model);
    if (validated) return { ok: true };
    const options = await this.models(id);
    const option = options?.find((o) => o.id === model);
    if (option?.selectable) return { ok: true };
    return {
      ok: false,
      reason: option
        ? `« ${model} » doit d'abord réussir le test de sortie structurée pour servir de modèle de décision.`
        : `« ${model} » n'est pas un modèle de décision proposé par « ${r.name} ».`,
    };
  }
}
