import { type FormEvent, useCallback, useEffect, useState } from "react";
import { api, listOf } from "../api";
import { dollars } from "./Costs";

type Price = { model: string; inputPerMillion: number; outputPerMillion: number };

/** Table de prix d'un Fournisseur : sert quand le Fournisseur n'annonce pas lui-même le coût d'un appel. */
export function PricesEditor({ providerId, models }: { providerId: number; models: string[] }) {
  const [prices, setPrices] = useState<Price[]>([]);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setPrices(listOf<Price>((await api<Price[]>("GET", `/api/providers/${providerId}/prices`)).data));
  }, [providerId]);
  useEffect(() => {
    void load();
  }, [load]);

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const r = await api<Price[] | { error: string }>("POST", `/api/providers/${providerId}/prices`, {
      model: String(f.get("model")),
      price: { inputPerMillion: Number(f.get("input")), outputPerMillion: Number(f.get("output")) },
    });
    if (!Array.isArray(r.data)) return setError(r.data.error);
    setError("");
    setPrices(r.data);
    form.reset();
  }
  async function remove(model: string) {
    setPrices(
      listOf<Price>(
        (await api<Price[]>("POST", `/api/providers/${providerId}/prices`, { model, price: null })).data,
      ),
    );
  }

  return (
    <section className="provider-section" aria-label="Prix des modèles">
      <h3>Prix des modèles</h3>
      <p className="muted small">
        En dollars par million de jetons. Utilisés quand le Fournisseur n'annonce pas le coût de chaque appel
        (OpenRouter l'annonce) ; sans prix, l'appel est compté « sans prix ».
      </p>
      {prices.length > 0 && (
        <ul className="models">
          {prices.map((p) => (
            <li key={p.model}>
              <code className="model-name">{p.model}</code>
              <span className="muted small num">
                entrée {dollars(p.inputPerMillion)} · sortie {dollars(p.outputPerMillion)}
              </span>
              <button
                type="button"
                className="secondary small"
                aria-label={`Supprimer le prix de ${p.model}`}
                onClick={() => remove(p.model)}
              >
                Supprimer
              </button>
            </li>
          ))}
        </ul>
      )}
      <form className="row" onSubmit={save}>
        <label>
          Modèle
          <input name="model" list={`models-${providerId}`} required />
          <datalist id={`models-${providerId}`}>
            {models.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </label>
        <label>
          Entrée ($)
          <input name="input" type="number" min={0} step="any" required />
        </label>
        <label>
          Sortie ($)
          <input name="output" type="number" min={0} step="any" required />
        </label>
        <button type="submit" className="secondary">
          Ajouter ce prix
        </button>
      </form>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
