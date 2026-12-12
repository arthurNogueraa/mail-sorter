import {
  type CategoryDef,
  DEFAULT_INPUT_SETTINGS,
  DEFAULT_STRATEGY,
  type InputSettings,
  type ProfileContent,
} from "@mail-sorter/core";
import { useCallback, useEffect, useState } from "react";
import { api, listOf } from "../api";
import { EmptyIllustration } from "../illustrations";
import { Skeleton } from "../loading";
import { modelLabel } from "../model-label";
import { diffProfiles } from "../profile-diff";
import { CategoryTreeEditor } from "./CategoryTreeEditor";
import { ExportLink, ProfileImport } from "./ProfileImport";

type Version = { number: number; content: ProfileContent; createdAt: string };
type Profile = { id: number; name: string; version: Version };
type ProviderLite = { id: number; name: string };
type ModelOption = {
  id: string;
  selectable: boolean;
  name?: string | null;
  qualityIndex?: number | null;
  recommended?: boolean;
};
type Trial =
  | {
      ok: true;
      retained: { id: string; path: string }[];
      justification: string;
      modelUsed: string;
      scores: Record<string, number>;
      action: { kind: "move"; folder: string[] } | { kind: "stay"; reason: string };
    }
  | { ok: false; error: string };
type Problem = { errors?: string[]; error?: string };

const EMPTY: Omit<ProfileContent, "providerId" | "model"> = {
  fallback: null,
  temperature: 0,
  input: DEFAULT_INPUT_SETTINGS,
  instructions: "",
  masking: false,
  threshold: 0.6,
  strategy: DEFAULT_STRATEGY,
  categories: [],
};

const INPUT_FIELDS: [keyof Omit<InputSettings, "bodyMaxChars">, string][] = [
  ["sender", "Expéditeur"],
  ["recipients", "Destinataires"],
  ["subject", "Sujet"],
  ["date", "Date"],
  ["body", "Corps"],
  ["attachments", "Pièces jointes"],
  ["listHeaders", "En-têtes de liste"],
];

export function Profiles() {
  const [profiles, setProfiles] = useState<Profile[] | null>(null);
  const [editing, setEditing] = useState<Profile | "new" | null>(null);
  const [importing, setImporting] = useState(false);
  const load = useCallback(
    async () => setProfiles(listOf<Profile>((await api<Profile[]>("GET", "/api/profiles")).data)),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);

  if (editing) {
    return (
      <ProfileEditor
        initial={editing === "new" ? null : editing}
        onClose={() => {
          setEditing(null);
          void load();
        }}
      />
    );
  }
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Règles de tri</h1>
          <p className="muted">
            Chaque Profil de décision dit au modèle quelles Catégories existent et où ranger chaque email.
          </p>
        </div>
        <div className="row">
          <button type="button" className="secondary" onClick={() => setImporting(!importing)}>
            Importer un Profil
          </button>
          <button type="button" onClick={() => setEditing("new")}>
            Nouveau Profil
          </button>
        </div>
      </header>
      {importing && (
        <ProfileImport
          onDone={() => {
            setImporting(false);
            void load();
          }}
        />
      )}
      {profiles === null && <Skeleton rows={3} />}
      {profiles?.length === 0 && (
        <section className="empty-state">
          <EmptyIllustration kind="rules" />
          <h2>Aucun Profil pour l'instant</h2>
          <p className="muted">
            Créez un Profil : ses Catégories décrivent comment vos emails doivent être rangés.
          </p>
          <button type="button" onClick={() => setEditing("new")}>
            Créer un Profil
          </button>
        </section>
      )}
      {profiles && profiles.length > 0 && (
        <ul className="list-rows">
          {profiles.map((p) => (
            <li key={p.id}>
              <section aria-label={p.name} className="list-row">
                <div className="grow">
                  <h2>{p.name}</h2>
                  <p className="muted small">
                    {p.version.content.categories
                      .filter((c) => !c.parentId)
                      .map((c) => c.name)
                      .join(" · ") || "Aucune Catégorie"}
                  </p>
                </div>
                <span className="tag">Version {p.version.number}</span>
                <span className="muted small mono">{p.version.content.model}</span>
                <ExportLink profileId={p.id} label="Exporter" />
                <button type="button" className="secondary small" onClick={() => setEditing(p)}>
                  Modifier
                </button>
              </section>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function ProfileEditor({ initial, onClose }: { initial: Profile | null; onClose: () => void }) {
  const [profile, setProfile] = useState<Profile | null>(initial);
  const [name, setName] = useState(initial?.name ?? "");
  const [content, setContent] = useState<ProfileContent>(
    initial?.version.content ?? { ...EMPTY, providerId: 0, model: "" },
  );
  const [providers, setProviders] = useState<ProviderLite[]>([]);
  const [models, setModels] = useState<Record<number, ModelOption[]>>({});
  const [problems, setProblems] = useState<string[]>([]);
  const [sample, setSample] = useState({ subject: "", from: "", text: "" });
  const [prompt, setPrompt] = useState<{ system: string; user: string } | null>(null);
  const [trial, setTrial] = useState<Trial | null>(null);
  const [history, setHistory] = useState<Version[] | null>(null);
  const [comparison, setComparison] = useState<{ number: number; changes: string[] } | null>(null);
  const savedIds = new Set((profile?.version.content.categories ?? []).map((c) => c.id));

  useEffect(() => {
    void api<ProviderLite[]>("GET", "/api/providers").then((r) => setProviders(listOf<ProviderLite>(r.data)));
  }, []);
  const loadModels = useCallback(
    async (providerId: number) => {
      if (!providerId || models[providerId]) return;
      const r = await api<ModelOption[]>("GET", `/api/providers/${providerId}/models`);
      setModels((m) => ({
        ...m,
        [providerId]: Array.isArray(r.data) ? r.data.filter((o) => o.selectable) : [],
      }));
    },
    [models],
  );
  useEffect(() => {
    void loadModels(content.providerId);
    if (content.fallback) void loadModels(content.fallback.providerId);
  }, [content.providerId, content.fallback, loadModels]);

  const set = (patch: Partial<ProfileContent>) => setContent((c) => ({ ...c, ...patch }));
  const emailSample = () => ({
    from: { address: sample.from || "exemple@exemple.test" },
    subject: sample.subject,
    text: sample.text,
  });
  const showProblems = (p: Problem) =>
    setProblems(p.errors ?? (p.error ? [p.error] : ["Erreur inattendue."]));

  async function preview() {
    const r = await api<{ system: string; user: string } & Problem>("POST", "/api/profiles/preview", {
      content,
      email: emailSample(),
    });
    if (r.status === 200) {
      setProblems([]);
      setPrompt(r.data);
    } else showProblems(r.data);
  }
  async function tryIt() {
    setTrial(null);
    const r = await api<Trial & Problem>("POST", "/api/profiles/try", { content, email: emailSample() });
    if (r.status === 200) {
      setProblems([]);
      setTrial(r.data);
    } else showProblems(r.data);
  }
  async function save() {
    const r = profile
      ? await api<Profile & Problem>("PUT", `/api/profiles/${profile.id}`, { name, content })
      : await api<Profile & Problem>("POST", "/api/profiles", { name, content });
    if (r.status < 300) {
      setProblems([]);
      setProfile(r.data);
      setContent(r.data.version.content);
      if (history) await openHistory(r.data.id);
    } else showProblems(r.data);
  }
  async function openHistory(id = profile?.id) {
    if (!id) return;
    setHistory(listOf<Version>((await api<Version[]>("GET", `/api/profiles/${id}/versions`)).data));
  }
  async function restore(number: number) {
    if (!profile) return;
    const r = await api<Profile>("POST", `/api/profiles/${profile.id}/versions/${number}/restore`);
    setProfile(r.data);
    setContent(r.data.version.content);
    setComparison(null);
    await openHistory(profile.id);
  }

  const modelSelect = (
    label: string,
    providerId: number,
    model: string,
    onPick: (p: number, m: string) => void,
  ) => (
    <div className="row">
      <label>
        {label === "Modèle" ? "Fournisseur" : "Fournisseur de repli"}
        <select
          aria-label={label === "Modèle" ? "Fournisseur" : "Fournisseur de repli"}
          value={providerId || ""}
          onChange={(e) => onPick(Number(e.target.value), "")}
        >
          <option value="">{label === "Modèle" ? "Choisir…" : "Aucun"}</option>
          {providers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        {label}
        <select
          aria-label={label}
          value={model}
          onChange={(e) => onPick(providerId, e.target.value)}
          disabled={!providerId}
        >
          <option value="">Choisir…</option>
          {(models[providerId] ?? []).map((m) => (
            <option key={m.id} value={m.id}>
              {modelLabel(m)}
            </option>
          ))}
        </select>
      </label>
    </div>
  );

  return (
    <div className="editor">
      <div className="row between editor-head">
        <h1>{profile ? profile.name : "Nouveau Profil"}</h1>
        <div className="row">
          {profile && (
            <span className="tag ok" role="status" aria-label="Version courante">
              Version {profile.version.number}
            </span>
          )}
          {profile && (
            <button type="button" className="secondary" onClick={() => openHistory()}>
              Historique des Versions
            </button>
          )}
          <button type="button" className="secondary" onClick={onClose}>
            Fermer
          </button>
          <button type="button" onClick={save}>
            Enregistrer le Profil
          </button>
        </div>
      </div>
      {problems.length > 0 && (
        <ul className="error" role="alert">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}

      {/* Boutons et non liens : l'app route par l'ancre de l'URL. */}
      <nav className="editor-nav" aria-label="Sections du Profil">
        {[
          ["s-modele", "Modèle"],
          ["s-categories", "Catégories"],
          ["s-entree", "Ce que voit le modèle"],
          ["s-rangement", "Rangement"],
          ["s-essai", "Essayer"],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            className="link"
            onClick={() =>
              document.getElementById(id ?? "")?.scrollIntoView({ behavior: "smooth", block: "start" })
            }
          >
            {label}
          </button>
        ))}
      </nav>

      <section className="card wide" id="s-modele">
        <h2>Modèle</h2>
        <label>
          Nom du Profil
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        {modelSelect("Modèle", content.providerId, content.model, (providerId, model) =>
          set({ providerId, model }),
        )}
        {modelSelect(
          "Modèle de repli",
          content.fallback?.providerId ?? 0,
          content.fallback?.model ?? "",
          (providerId, model) => set({ fallback: providerId ? { providerId, model } : null }),
        )}
        <div className="row">
          <label>
            Température
            <input
              type="number"
              min={0}
              max={2}
              step={0.1}
              value={content.temperature ?? ""}
              onChange={(e) => set({ temperature: e.target.value === "" ? null : Number(e.target.value) })}
            />
          </label>
          <label>
            Seuil global
            <input
              type="number"
              min={0}
              max={1}
              step={0.05}
              value={content.threshold}
              onChange={(e) => set({ threshold: Number(e.target.value) })}
            />
          </label>
        </div>
      </section>

      <section className="card wide" id="s-categories">
        <h2>Catégories</h2>
        <CategoryTreeEditor
          categories={content.categories}
          savedIds={savedIds}
          onChange={(categories: CategoryDef[]) => set({ categories })}
        />
      </section>

      <section className="card wide" id="s-entree">
        <h2>Ce que voit le modèle</h2>
        <div className="checks">
          {INPUT_FIELDS.map(([key, label]) => (
            <label key={key} className="check">
              <input
                type="checkbox"
                checked={content.input[key]}
                onChange={(e) => set({ input: { ...content.input, [key]: e.target.checked } })}
              />
              {label}
            </label>
          ))}
          <label className="check">
            <input
              type="checkbox"
              checked={content.masking}
              onChange={(e) => set({ masking: e.target.checked })}
            />
            Masquer les données sensibles
          </label>
        </div>
        <label>
          Longueur max du corps
          <input
            type="number"
            min={100}
            step={100}
            value={content.input.bodyMaxChars}
            onChange={(e) => set({ input: { ...content.input, bodyMaxChars: Number(e.target.value) } })}
          />
        </label>
        <label>
          Consignes
          <textarea
            rows={3}
            value={content.instructions}
            onChange={(e) => set({ instructions: e.target.value })}
          />
        </label>
      </section>

      <section className="card wide" id="s-rangement">
        <h2>Rangement</h2>
        <label>
          Gabarit par défaut
          <input
            value={content.strategy.defaultTemplate}
            onChange={(e) => set({ strategy: { ...content.strategy, defaultTemplate: e.target.value } })}
          />
        </label>
        <label>
          Dossier de repli (emails sans Catégorie)
          <input
            value={content.strategy.fallbackFolder ?? ""}
            placeholder="vide : ils restent en place"
            onChange={(e) =>
              set({ strategy: { ...content.strategy, fallbackFolder: e.target.value || null } })
            }
          />
        </label>
        <p className="muted small">Variables : {"{categorie} {domaine} {expediteur} {annee} {mois}"}</p>
      </section>

      <section className="card wide" id="s-essai">
        <h2>Essayer</h2>
        <div className="grid2">
          <label>
            Sujet de l'email d'exemple
            <input
              value={sample.subject}
              onChange={(e) => setSample({ ...sample, subject: e.target.value })}
            />
          </label>
          <label>
            Expéditeur de l'email d'exemple
            <input value={sample.from} onChange={(e) => setSample({ ...sample, from: e.target.value })} />
          </label>
        </div>
        <label>
          Texte de l'email d'exemple
          <textarea
            rows={3}
            value={sample.text}
            onChange={(e) => setSample({ ...sample, text: e.target.value })}
          />
        </label>
        <div className="row">
          <button type="button" className="secondary" onClick={preview}>
            Voir le prompt
          </button>
          <button type="button" onClick={tryIt}>
            Essayer sur cet email
          </button>
          <span className="muted small">L'essai appelle le modèle (un appel facturé).</span>
        </div>
        {prompt && (
          <>
            <section aria-label="Prompt système">
              <pre className="prompt">{prompt.system}</pre>
            </section>
            <section aria-label="Message envoyé">
              <pre className="prompt">{prompt.user}</pre>
            </section>
          </>
        )}
        {trial && (
          <section className="trial" aria-label="Résultat de l'essai">
            {trial.ok ? (
              <>
                <p>
                  Retenues : {trial.retained.length ? trial.retained.map((r) => r.path).join(", ") : "aucune"}{" "}
                  ({trial.modelUsed})
                </p>
                <p>
                  Action :{" "}
                  {trial.action.kind === "move"
                    ? `déplacer vers ${trial.action.folder.join("/")}`
                    : "rester en place"}
                </p>
                <p className="muted">{trial.justification}</p>
              </>
            ) : (
              <p className="error">{trial.error}</p>
            )}
          </section>
        )}
      </section>

      {history && (
        <section className="card wide" aria-label="Historique">
          <h2>Historique des Versions</h2>
          <ul className="models">
            {history.map((v) => (
              <li key={v.number}>
                <strong>Version {v.number}</strong>
                <span className="muted small">{new Date(v.createdAt).toLocaleString("fr-FR")}</span>
                {profile && (
                  <ExportLink
                    profileId={profile.id}
                    version={v.number}
                    label={`Exporter la Version ${v.number}`}
                  />
                )}
                {profile && v.number !== profile.version.number && (
                  <>
                    <button
                      type="button"
                      className="secondary small"
                      aria-label={`Comparer la Version ${v.number} à la Version courante`}
                      onClick={() =>
                        setComparison({ number: v.number, changes: diffProfiles(v.content, content) })
                      }
                    >
                      Comparer
                    </button>
                    <button
                      type="button"
                      className="small"
                      aria-label={`Restaurer la Version ${v.number}`}
                      onClick={() => restore(v.number)}
                    >
                      Restaurer
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
          {comparison && (
            <section aria-label="Comparaison">
              <h3>Version {comparison.number} → courante</h3>
              {comparison.changes.length ? (
                <ul>
                  {comparison.changes.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              ) : (
                <p className="muted">Aucune différence.</p>
              )}
            </section>
          )}
        </section>
      )}
    </div>
  );
}
