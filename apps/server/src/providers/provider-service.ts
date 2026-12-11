import type { Database } from "bun:sqlite";
import { classifyModel, type ModelVerdict } from "@mail-sorter/core";
import type { SecretDescription, SecretVault } from "../secrets/secret-vault";
import {
  type CallResult,
  createProviderClient,
  type ProviderClient,
  type ProviderConnection,
  type ProviderKind,
} from "./provider-client";

export type ProviderInput = { name: string; kind: ProviderKind; baseUrl?: string | null; apiKey: string };
export type ProviderPatch = { name?: string; baseUrl?: string | null; apiKey?: string };
/** Vue publique d'un Fournisseur : jamais de clé en clair. */
export type ProviderView = {
  id: number;
  name: string;
  kind: ProviderKind;
  baseUrl: string | null;
  apiKey: SecretDescription;
};
export type ModelOption = { id: string; selectable: boolean; verdict: "decision" | "needs-test" };

type Row = { id: number; name: string; kind: ProviderKind; base_url: string | null };
const keyRef = (id: number) => `provider:${id}:api-key`;

export class ProviderService {
  constructor(
    private readonly db: Database,
    private readonly vault: SecretVault,
    private readonly makeClient: (conn: ProviderConnection) => ProviderClient = createProviderClient,
  ) {}

  private row(id: number): Row | null {
    return this.db
      .query<Row, [number]>("SELECT id, name, kind, base_url FROM providers WHERE id = ?")
      .get(id);
  }

  private view(r: Row): ProviderView {
    return {
      id: r.id,
      name: r.name,
      kind: r.kind,
      baseUrl: r.base_url,
      apiKey: this.vault.describe(keyRef(r.id)),
    };
  }

  /** Client SDK d'un Fournisseur enregistré (la clé reste interne au serveur). */
  clientFor(id: number): ProviderClient {
    const r = this.row(id);
    if (!r) throw new Error(`Fournisseur ${id} introuvable.`);
    return this.client(r);
  }

  private client(r: Row): ProviderClient {
    return this.makeClient({
      kind: r.kind,
      baseUrl: r.base_url ?? undefined,
      apiKey: this.vault.reveal(keyRef(r.id)),
    });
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
      .query<Row, []>("SELECT id, name, kind, base_url FROM providers ORDER BY name")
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
      });
    }
    return options.sort((a, b) => a.id.localeCompare(b.id));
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
