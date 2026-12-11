import { count } from "@mail-sorter/core";
import { type ChangeEvent, type FormEvent, useState } from "react";
import { api } from "../api";
import { FilePicker } from "../file-picker";

type Preview = {
  name: string;
  sourceVersion: number;
  provider: { name: string; type: string };
  model: string;
  fallback: { provider: { name: string; type: string }; model: string } | null;
  categories: string[];
  pinnedExamples: number;
  conflict: { id: number; name: string } | null;
  providers: { id: number; name: string; type: string; match: "name" | "type" | null }[];
  suggestedProviderId: number | null;
  suggestedFallbackProviderId: number | null;
};

/** Lien de téléchargement de l'export YAML d'une Version (la courante si `version` est absent). */
export function ExportLink({
  profileId,
  version,
  label,
}: {
  profileId: number;
  version?: number;
  label: string;
}) {
  const [withExamples, setWithExamples] = useState(false);
  const query = new URLSearchParams();
  if (version !== undefined) query.set("version", String(version));
  if (withExamples) query.set("includeExamples", "1");
  return (
    <span className="row">
      <a className="button secondary small" href={`/api/profiles/${profileId}/export?${query}`} download>
        {label}
      </a>
      <label className="check small" title="Les exemples contiennent des extraits d'emails réels.">
        <input type="checkbox" checked={withExamples} onChange={(e) => setWithExamples(e.target.checked)} />
        inclure les exemples épinglés
      </label>
      {withExamples && (
        <span className="error small" role="note">
          Attention : les exemples contiennent des extraits d'emails (masqués si le Profil active le
          masquage).
        </span>
      )}
    </span>
  );
}

/** Import d'un Profil depuis un fichier YAML ou JSON exporté par une autre installation. */
export function ProfileImport({ onDone }: { onDone: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");

  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const content = await file.text();
    setText(content);
    const r = await api<Preview & { error?: string }>("POST", "/api/profiles/import/preview", {
      text: content,
    });
    if (r.status !== 200) {
      setPreview(null);
      return setError(r.data.error ?? "Fichier refusé.");
    }
    setError("");
    setPreview(r.data);
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!preview || text === null) return;
    const f = new FormData(e.currentTarget);
    const mode = preview.conflict && f.get("mode") === "new-version" ? "new-version" : "new";
    const fallback = f.get("fallbackProviderId");
    const r = await api<{ error?: string; errors?: string[] }>("POST", "/api/profiles/import", {
      text,
      providerId: Number(f.get("providerId")),
      fallbackProviderId: fallback ? Number(fallback) : null,
      mode,
      ...(mode === "new-version" ? { targetProfileId: preview.conflict?.id } : {}),
    });
    if (r.status >= 300) return setError(r.data.error ?? r.data.errors?.join(" ") ?? "Import impossible.");
    onDone();
  }

  return (
    <section className="card wide" aria-label="Importer un Profil">
      <h2>Importer un Profil</h2>
      <FilePicker
        label="Fichier exporté (YAML ou JSON)"
        accept=".yaml,.yml,.json,application/yaml,application/json"
        onChange={pick}
      />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {preview && (
        <form onSubmit={submit} aria-label="Résumé de l'import">
          <p>
            <strong>{preview.name}</strong> (Version {preview.sourceVersion}) · modèle{" "}
            <code>{preview.model}</code> chez « {preview.provider.name} » · {preview.categories.length}{" "}
            Catégories
            {preview.pinnedExamples > 0 &&
              ` · ${count(preview.pinnedExamples, "exemple épinglé", "exemples épinglés")}`}
          </p>
          <p className="muted small">{preview.categories.join(", ")}</p>
          {preview.providers.length === 0 ? (
            <p className="error">
              Ajoutez d'abord un Fournisseur : le Profil doit être associé à un Fournisseur local.
            </p>
          ) : (
            <label>
              Fournisseur local pour « {preview.provider.name} »
              <select
                name="providerId"
                defaultValue={preview.suggestedProviderId ?? preview.providers[0]?.id}
              >
                {preview.providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.match === "name" ? " (même nom)" : p.match === "type" ? " (même type)" : ""}
                  </option>
                ))}
              </select>
            </label>
          )}
          {preview.fallback && (
            <label>
              Fournisseur local du modèle de repli ({preview.fallback.model})
              <select name="fallbackProviderId" defaultValue={preview.suggestedFallbackProviderId ?? ""}>
                <option value="">Pas de modèle de repli</option>
                {preview.providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {preview.conflict && (
            <fieldset>
              <legend>Un Profil « {preview.conflict.name} » existe déjà</legend>
              <label className="check">
                <input type="radio" name="mode" value="new-version" defaultChecked />
                Ajouter comme nouvelle Version de « {preview.conflict.name} »
              </label>
              <label className="check">
                <input type="radio" name="mode" value="new" />
                Importer comme nouveau Profil « {preview.name} (importé) »
              </label>
            </fieldset>
          )}
          <p className="muted small">Le modèle est vérifié chez le Fournisseur choisi. Rien n'est écrasé.</p>
          <button type="submit" disabled={preview.providers.length === 0}>
            Importer
          </button>
        </form>
      )}
    </section>
  );
}
