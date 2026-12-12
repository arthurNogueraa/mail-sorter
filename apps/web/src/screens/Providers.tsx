import { type FormEvent, useCallback, useEffect, useState } from "react";
import { api, listOf } from "../api";
import { Loader, Skeleton } from "../loading";
import { modelLabel } from "../model-label";
import { dollars, MonthCosts } from "./Costs";
import { PricesEditor } from "./Prices";

type Provider = {
  id: number;
  name: string;
  kind: "openrouter-decisions" | "openai-compatible" | "anthropic";
  baseUrl: string | null;
  apiKey: { status: string; masked: string };
  limits: { perMinute: number; concurrency: number; custom: boolean };
  budget: { monthly: number | null; spent: number; state: "ok" | "warning" | "exceeded" };
};
type ModelOption = {
  id: string;
  verdict: "decision" | "needs-test";
  selectable: boolean;
  name?: string | null;
  qualityIndex?: number | null;
  recommended?: boolean;
};
type CallResult = { ok: true; latencyMs: number } | { ok: false; error: string };

export function Providers() {
  const [providers, setProviders] = useState<Provider[] | null>(null);
  const [editing, setEditing] = useState<Provider | "new" | null>(null);
  const load = useCallback(
    async () => setProviders(listOf<Provider>((await api<Provider[]>("GET", "/api/providers")).data)),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <>
      <div className="row between">
        <h2>Fournisseurs de modèles</h2>
        <button type="button" onClick={() => setEditing("new")}>
          Ajouter un Fournisseur
        </button>
      </div>
      {editing && (
        <ProviderForm
          provider={editing === "new" ? null : editing}
          onDone={() => {
            setEditing(null);
            void load();
          }}
        />
      )}
      <MonthCosts />
      {providers === null && <Skeleton rows={2} />}
      {providers?.length === 0 && <p className="muted">Aucun Fournisseur pour l'instant.</p>}
      {providers?.map((p) => (
        <ProviderCard key={p.id} provider={p} onEdit={() => setEditing(p)} onDeleted={load} />
      ))}
    </>
  );
}

export function ProviderForm({ provider, onDone }: { provider: Provider | null; onDone: () => void }) {
  const [kind, setKind] = useState<string>("openrouter-decisions");
  const [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const baseUrl = String(f.get("baseUrl") ?? "").trim() || null;
    const apiKey = String(f.get("apiKey") ?? "");
    // Limites vides = valeurs par défaut (selon que le Fournisseur est local ou distant).
    const perMinute = Number(f.get("perMinute") || 0);
    const concurrency = Number(f.get("concurrency") || 0);
    const limits = perMinute && concurrency ? { perMinute, concurrency } : null;
    const budgetRaw = String(f.get("monthlyBudget") ?? "").trim();
    const monthlyBudget = budgetRaw === "" ? null : Number(budgetRaw);
    const r = provider
      ? await api<{ error?: string }>("PATCH", `/api/providers/${provider.id}`, {
          name: f.get("name"),
          baseUrl,
          limits,
          monthlyBudget,
          ...(apiKey ? { apiKey } : {}),
        })
      : await api<{ error?: string }>("POST", "/api/providers", {
          name: f.get("name"),
          kind: f.get("kind"),
          baseUrl,
          apiKey,
        });
    r.status < 300 ? onDone() : setError(r.data?.error ?? "Enregistrement impossible.");
  }
  return (
    <form
      className="card wide"
      onSubmit={submit}
      aria-label={provider ? `Modifier ${provider.name}` : "Nouveau Fournisseur"}
    >
      {!provider && (
        <label>
          Type
          <select name="kind" aria-label="Type" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="openrouter-decisions">OpenRouter : modèles de décision (recommandé)</option>
            <optgroup label="Avancé">
              <option value="openai-compatible">
                OpenAI-compatible (OpenAI, OpenRouter chat, Ollama, LM Studio)
              </option>
              <option value="anthropic">Anthropic (Claude)</option>
            </optgroup>
          </select>
          {kind === "openrouter-decisions" && (
            <span className="field-help">
              Des modèles spécialisés pour classer, très peu chers. Il suffit d'une clé OpenRouter
              (openrouter.ai, rubrique Keys).
            </span>
          )}
        </label>
      )}
      <label>
        Nom
        <input
          name="name"
          defaultValue={provider?.name ?? (kind === "openrouter-decisions" ? "OpenRouter" : "")}
          required
        />
      </label>
      <label>
        Adresse de l'API
        <input
          name="baseUrl"
          type="url"
          defaultValue={provider?.baseUrl ?? ""}
          placeholder={
            (provider?.kind ?? kind) === "openrouter-decisions"
              ? "https://openrouter.ai (par défaut)"
              : "https://openrouter.ai/api/v1"
          }
        />
      </label>
      <label>
        {provider ? "Nouvelle clé d'API" : "Clé d'API"}
        <input
          name="apiKey"
          type="password"
          autoComplete="off"
          required={!provider}
          placeholder={provider ? `Actuelle : ${provider.apiKey.masked} (laisser vide pour la garder)` : ""}
        />
      </label>
      {provider && (
        <div className="row">
          <label>
            Requêtes par minute
            <input
              name="perMinute"
              type="number"
              min={1}
              defaultValue={provider.limits.custom ? provider.limits.perMinute : ""}
              placeholder={`défaut : ${provider.limits.perMinute}`}
            />
          </label>
          <label>
            Budget mensuel ($)
            <input
              name="monthlyBudget"
              type="number"
              min={0}
              step="any"
              defaultValue={provider.budget.monthly ?? ""}
              placeholder="aucun"
            />
          </label>
          <label>
            Appels simultanés
            <input
              name="concurrency"
              type="number"
              min={1}
              defaultValue={provider.limits.custom ? provider.limits.concurrency : ""}
              placeholder={`défaut : ${provider.limits.concurrency}`}
            />
          </label>
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="row">
        <button type="submit">Enregistrer</button>
        <button type="button" className="secondary" onClick={onDone}>
          Annuler
        </button>
      </div>
    </form>
  );
}

function ProviderCard({
  provider,
  onEdit,
  onDeleted,
}: {
  provider: Provider;
  onEdit: () => void;
  onDeleted: () => void;
}) {
  const [models, setModels] = useState<ModelOption[] | null>(null);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const loadModels = useCallback(async () => {
    const r = await api<ModelOption[] | { error: string }>("GET", `/api/providers/${provider.id}/models`);
    setModels(Array.isArray(r.data) ? r.data : []);
    if (!Array.isArray(r.data) && r.status !== 409) setMessage(r.data.error);
  }, [provider.id]);
  useEffect(() => {
    void loadModels();
  }, [loadModels]);

  async function test(model: string) {
    setMessage("Test en cours…");
    setWorking(true);
    const r = (await api<CallResult>("POST", `/api/providers/${provider.id}/test`, { model })).data;
    setWorking(false);
    setMessage(r.ok ? `OK : ${model} a répondu en ${r.latencyMs} ms.` : `Échec : ${r.error}`);
  }
  async function validate(model: string) {
    setMessage("Test de sortie structurée en cours…");
    setWorking(true);
    const r = (await api<CallResult>("POST", `/api/providers/${provider.id}/models/validate`, { model }))
      .data;
    setWorking(false);
    setMessage(r.ok ? `${model} est validé comme modèle de décision.` : `Échec : ${r.error}`);
    await loadModels();
  }
  async function remove() {
    await api("DELETE", `/api/providers/${provider.id}`);
    onDeleted();
  }

  const needsKey = provider.apiKey.status === "needs-reentry";
  const budget = provider.budget;
  const used = budget.monthly ? Math.min(1, budget.spent / budget.monthly) : null;
  return (
    <section className="card wide provider-card" aria-label={provider.name}>
      <header className="provider-head">
        <div>
          <h2>{provider.name}</h2>
          <p className="muted small">
            {provider.kind === "anthropic"
              ? "Anthropic"
              : provider.kind === "openrouter-decisions"
                ? "OpenRouter, modèles de décision"
                : "OpenAI-compatible"}{" "}
            · {provider.baseUrl ?? "adresse par défaut"}
          </p>
        </div>
        <div className="row">
          <button type="button" className="secondary small" onClick={onEdit}>
            Modifier
          </button>
          {confirmDelete ? (
            <>
              <button type="button" className="danger small" onClick={remove}>
                Confirmer la suppression
              </button>
              <button type="button" className="secondary small" onClick={() => setConfirmDelete(false)}>
                Garder
              </button>
            </>
          ) : (
            <button type="button" className="secondary small" onClick={() => setConfirmDelete(true)}>
              Supprimer
            </button>
          )}
        </div>
      </header>

      {needsKey && (
        <div className="inline-alert" role="alert">
          <span>
            La clé d'API doit être ressaisie : la clé qui protège les secrets a été remplacée. Les tris qui
            utilisent ce Fournisseur sont en pause.
          </span>
          <button type="button" className="small" onClick={onEdit}>
            Ressaisir la clé
          </button>
        </div>
      )}

      <dl className="provider-facts">
        <div>
          <dt>Clé d'API</dt>
          <dd>
            <code>{provider.apiKey.masked || "absente"}</code>
          </dd>
        </div>
        <div>
          <dt>Ce mois</dt>
          <dd>
            <section aria-label="Budget">
              <span className="sr-only">Ce mois : </span>
              {dollars(budget.spent)}
              {budget.monthly !== null && (
                <span className="muted"> sur un budget de {dollars(budget.monthly)}</span>
              )}
              {budget.state === "warning" && <span className="warn-text"> · 80 % du budget atteint</span>}
              {budget.state === "exceeded" && (
                <span className="error"> · budget atteint, Passages suspendus</span>
              )}
            </section>
            {used !== null && (
              <progress className={`thin budget ${budget.state}`} max={1} value={used} aria-hidden="true" />
            )}
          </dd>
        </div>
      </dl>

      <section className="provider-section" aria-label="Modèles de décision">
        <h3>Modèles de décision</h3>
        {models === null ? (
          <Skeleton rows={2} label="Chargement des modèles…" />
        ) : models.length === 0 ? (
          <p className="muted small">
            {needsKey
              ? "La liste des modèles revient une fois la clé ressaisie."
              : "Aucun modèle de décision proposé par ce Fournisseur."}
          </p>
        ) : (
          <ul className="models" aria-label="Modèles">
            {models.map((m) => (
              <li key={m.id}>
                <span className="model-name">
                  {m.name ? <strong>{modelLabel(m)}</strong> : null}
                  <code>{m.id}</code>
                </span>
                <span className={`pill ${m.selectable ? "ok" : ""}`}>
                  {m.selectable ? "choisissable" : "à tester"}
                </span>
                <button
                  type="button"
                  className="secondary small"
                  aria-label={`Tester ${m.id}`}
                  onClick={() => test(m.id)}
                >
                  Tester
                </button>
                {!m.selectable && (
                  <button
                    type="button"
                    className="small"
                    aria-label={`Valider ${m.id}`}
                    onClick={() => validate(m.id)}
                  >
                    Valider
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <PricesEditor providerId={provider.id} models={(models ?? []).map((m) => m.id)} />
      {message && (
        <p role="status" className="status-line">
          {working && <Loader size={15} />}
          {message}
        </p>
      )}
    </section>
  );
}
