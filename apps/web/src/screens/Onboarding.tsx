import { count } from "@mail-sorter/core";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { api, listOf } from "../api";
import { BusyButton, LoadingPanel, TaskProgress } from "../loading";
import { modelLabel } from "../model-label";
import { SORT_MODE_HELP, SORT_MODE_LABELS, SORT_MODES, type SortMode } from "../sort-modes";
import { followTask, type TaskView } from "../tasks";
import { MailboxForm } from "./Mailboxes";
import { ProviderForm } from "./Providers";

type StepId = "account" | "provider" | "mailbox" | "profile" | "activation";
export type OnboardingState = {
  complete: boolean;
  dismissed: boolean;
  current: StepId | null;
  steps: { id: StepId; label: string; status: "done" | "skipped" | "todo" }[];
};
type Template = { id: string; name: string; description: string; categories: string[] };
type ProviderLite = { id: number; name: string };
type ModelOption = {
  id: string;
  selectable: boolean;
  name?: string | null;
  qualityIndex?: number | null;
  recommended?: boolean;
};
type MailboxLite = { id: number; name: string; active: boolean; profile: { id: number } | null };

const STATUS = { done: "fait", skipped: "passé", todo: "à faire" } as const;

const INTRO: Partial<Record<StepId, { title: string; text: string }>> = {
  mailbox: {
    title: "Votre boîte email",
    text: "Indiquez l'adresse et le mot de passe du compte à trier. mail-sorter s'y connecte en IMAP, comme un logiciel de messagerie.",
  },
  provider: {
    title: "Le modèle de langage",
    text: "Un modèle de langage lit chaque nouvel email et choisit sa Catégorie. OpenRouter donne accès à de nombreux modèles avec une seule clé ; un modèle local (Ollama, LM Studio) fonctionne aussi.",
  },
  profile: {
    title: "Vos règles de tri",
    text: "Partez d'un modèle de règles : vous pourrez renommer, ajouter ou retirer des Catégories ensuite.",
  },
  activation: {
    title: "Aperçu, puis activation",
    text: "Voyez comment vos derniers emails seraient rangés, puis activez le tri en Mode simulation : rien n'est déplacé tant que vous ne l'avez pas décidé.",
  },
};

/** Assistant de premier lancement : guide jusqu'à une première Boîte triée en Mode simulation. */
export function OnboardingScreen({ onChange }: { onChange: () => void }) {
  const [state, setState] = useState<OnboardingState | null>(null);
  const [shown, setShown] = useState<StepId | null>(null);
  const [message, setMessage] = useState("");
  const load = useCallback(async () => {
    const r = await api<OnboardingState>("GET", "/api/onboarding");
    setState(r.data);
    setShown(r.data.current);
    onChange();
  }, [onChange]);
  useEffect(() => {
    void load();
  }, [load]);
  if (!state) return <LoadingPanel full />;

  async function post(path: string, body?: unknown) {
    const r = await api<OnboardingState>("POST", path, body);
    setState(r.data);
    setShown(r.data.current);
    onChange();
  }
  async function afterProvider() {
    // Test de la clé et de l'adresse : la liste des modèles de décision doit se charger.
    const providers = listOf<ProviderLite>((await api<ProviderLite[]>("GET", "/api/providers")).data);
    const last = providers.at(-1);
    if (last) {
      const models = await api<ModelOption[] | { error: string }>("GET", `/api/providers/${last.id}/models`);
      setMessage(
        Array.isArray(models.data)
          ? `Fournisseur « ${last.name} » joint : ${count(models.data.filter((m) => m.selectable).length, "modèle de décision disponible", "modèles de décision disponibles")}.`
          : `Fournisseur enregistré, mais le test a échoué : ${models.data.error}`,
      );
    }
    await load();
  }
  const done = state.steps.filter((s) => s.status === "done").length;
  const intro = shown ? INTRO[shown] : undefined;

  return (
    <div className="onboarding">
      <header className="page-head">
        <div>
          <h1>Premiers pas</h1>
          <p className="muted">
            Quelques étapes pour que vos emails se rangent tout seuls. Rien n'est déplacé avant que vous
            l'ayez décidé.
          </p>
          <progress className="thin" max={state.steps.length} value={done} aria-label="Avancement" />
        </div>
      </header>
      <div className="onboarding-body">
        <ol className="stepper" aria-label="Étapes">
          {state.steps.map((s, i) => (
            <li key={s.id} aria-current={s.id === shown ? "step" : undefined} className={s.status}>
              <span className="bullet" aria-hidden="true">
                {s.status === "done" ? "✓" : i + 1}
              </span>
              <span className="what">
                <button
                  type="button"
                  className="link"
                  onClick={() => setShown(s.id)}
                  disabled={s.id === "account"}
                >
                  {s.label}
                </button>{" "}
                <span className="muted small">({STATUS[s.status]})</span>
              </span>
              {s.status === "skipped" && (
                <button
                  type="button"
                  className="secondary small"
                  aria-label={`Reprendre l'étape ${s.label}`}
                  onClick={() => post("/api/onboarding/resume", { step: s.id })}
                >
                  Reprendre
                </button>
              )}
            </li>
          ))}
        </ol>
        <div className="onboarding-step">
          {message && <p role="status">{message}</p>}
          {state.complete ? (
            <section className="card wide done-card" aria-label="Terminé">
              <h2>C'est prêt</h2>
              <p>
                Votre Boîte est activée : chaque décision apparaît dans l'Activité avec sa raison. Corrigez ce
                qui ne va pas ; le mode de tri (Simulation, Avec validation, Automatique) se change à tout
                moment depuis l'écran Boîtes.
              </p>
              <div className="row">
                <button
                  type="button"
                  onClick={() => post("/api/onboarding/dismiss").then(() => (window.location.hash = "#/"))}
                >
                  Voir l'Activité
                </button>
              </div>
            </section>
          ) : (
            <>
              {intro && (
                <div className="step-intro">
                  <h2>{intro.title}</h2>
                  <p className="muted">{intro.text}</p>
                </div>
              )}
              {shown === "provider" && <ProviderForm provider={null} onDone={afterProvider} />}
              {shown === "mailbox" && <MailboxForm mailbox={null} onDone={load} />}
              {shown === "profile" && <ProfileStep onDone={load} />}
              {shown === "activation" && <ActivationStep onDone={load} />}
              <div className="row">
                {shown &&
                  shown !== "account" &&
                  state.steps.find((s) => s.id === shown)?.status === "todo" && (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => post("/api/onboarding/skip", { step: shown })}
                    >
                      Passer cette étape
                    </button>
                  )}
                <button
                  type="button"
                  className="link"
                  onClick={() => post("/api/onboarding/dismiss").then(() => (window.location.hash = "#/"))}
                >
                  Terminer plus tard
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function ProfileStep({ onDone }: { onDone: () => void }) {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [providers, setProviders] = useState<ProviderLite[]>([]);
  const [providerId, setProviderId] = useState<number | null>(null);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    void api<Template[]>("GET", "/api/profile-templates").then((r) => setTemplates(listOf<Template>(r.data)));
    void api<ProviderLite[]>("GET", "/api/providers").then((r) => {
      const data = listOf<ProviderLite>(r.data);
      setProviders(data);
      setProviderId(data[0]?.id ?? null);
    });
  }, []);
  useEffect(() => {
    if (providerId === null) return;
    void api<ModelOption[] | { error: string }>("GET", `/api/providers/${providerId}/models`).then((r) =>
      setModels(Array.isArray(r.data) ? r.data.filter((m) => m.selectable) : []),
    );
  }, [providerId]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const r = await api<{ error?: string; errors?: string[] }>("POST", "/api/profiles/from-template", {
      templateId: String(f.get("template")),
      name: String(f.get("name")),
      providerId,
      model: String(f.get("model")),
    });
    if (r.status !== 201) return setError(r.data.error ?? r.data.errors?.join(" ") ?? "Création impossible.");
    onDone();
  }

  if (providers.length === 0) {
    return (
      <p className="muted">Ajoutez d'abord un Fournisseur : le Profil a besoin d'un modèle de décision.</p>
    );
  }
  return (
    <form className="card wide" aria-label="Profil à partir d'un modèle" onSubmit={submit}>
      <fieldset className="template-cards">
        <legend>Modèle de règles</legend>
        {templates.map((t, i) => (
          <label key={t.id} className="template-card">
            <input type="radio" name="template" value={t.id} defaultChecked={i === 0} />
            <span>
              <strong>{t.name}</strong> : {t.description}
              <span className="muted small"> ({t.categories.join(", ")})</span>
            </span>
          </label>
        ))}
      </fieldset>
      <label>
        Nom du Profil
        <input name="name" defaultValue="Mon tri" required />
      </label>
      <label>
        Fournisseur
        <select value={providerId ?? ""} onChange={(e) => setProviderId(Number(e.target.value))}>
          {providers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Modèle de décision
        <select name="model" required>
          {models.map((m) => (
            <option key={m.id} value={m.id}>
              {modelLabel(m)}
            </option>
          ))}
        </select>
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" disabled={models.length === 0}>
        Créer le Profil
      </button>
    </form>
  );
}

type PreviewItem = {
  subject: string;
  from: string;
  date: string;
  categories: string[];
  action: { kind: "move"; folder: string[] } | { kind: "stay"; reason: string } | null;
  justification: string;
  error: string | null;
};

const PREVIEW_SIZE = 10;

function ActivationStep({ onDone }: { onDone: () => void }) {
  const [mailboxes, setMailboxes] = useState<MailboxLite[]>([]);
  const [profiles, setProfiles] = useState<{ id: number; name: string }[]>([]);
  const [mailboxId, setMailboxId] = useState<number | null>(null);
  const [profileId, setProfileId] = useState<number | null>(null);
  const [preview, setPreview] = useState<PreviewItem[] | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [task, setTask] = useState<TaskView | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<SortMode>("simulation");
  useEffect(() => {
    void api<MailboxLite[]>("GET", "/api/mailboxes").then((r) => {
      const data = listOf<MailboxLite>(r.data);
      setMailboxes(data);
      setMailboxId(data[0]?.id ?? null);
    });
    void api<{ id: number; name: string }[]>("GET", "/api/profiles").then((r) => {
      const data = listOf<{ id: number; name: string }>(r.data);
      setProfiles(data);
      setProfileId(data.at(-1)?.id ?? null);
    });
  }, []);
  if (mailboxes.length === 0 || profiles.length === 0) {
    return <p className="muted">Il faut une Boîte et des règles de tri pour activer le tri.</p>;
  }

  async function runPreview() {
    if (!mailboxId || !profileId) return;
    setPreviewing(true);
    setError("");
    const r = await followTask<{ items: PreviewItem[]; error?: string }>(
      await api("POST", `/api/mailboxes/${mailboxId}/preview`, { profileId, limit: PREVIEW_SIZE }),
      setTask,
    );
    setPreviewing(false);
    setTask(null);
    if (r.status !== 200) return setError(r.data.error ?? "Aperçu impossible.");
    setPreview(r.data.items);
  }
  async function activate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!mailboxId || !profileId) return;
    setBusy(true);
    // Simulation proposée par défaut : rien n'est déplacé tant que l'utilisateur n'a pas vu les décisions.
    await api("PATCH", `/api/mailboxes/${mailboxId}`, { profileId, mode });
    const r = await api<{ error?: string }>("POST", `/api/mailboxes/${mailboxId}/activate`);
    setBusy(false);
    if (r.status !== 200) return setError(r.data.error ?? "Activation impossible.");
    onDone();
  }
  return (
    <form className="card wide" aria-label="Activation" onSubmit={activate}>
      <div className="grid2">
        <label>
          Boîte
          <select
            name="mailbox"
            value={mailboxId ?? ""}
            onChange={(e) => setMailboxId(Number(e.target.value))}
          >
            {mailboxes.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Règles de tri
          <select
            name="profile"
            value={profileId ?? ""}
            onChange={(e) => {
              setProfileId(Number(e.target.value));
              setPreview(null);
            }}
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <section className="preview" aria-label="Aperçu">
        <div className="row between">
          <h3>Aperçu sur vos {PREVIEW_SIZE} derniers emails</h3>
          <BusyButton
            className="secondary"
            onClick={runPreview}
            busy={previewing}
            busyLabel="Analyse en cours…"
          >
            {preview ? "Relancer l'aperçu" : "Voir l'aperçu"}
          </BusyButton>
        </div>
        {previewing && <TaskProgress task={task} label="Analyse des emails" />}
        <p className="muted small">
          Rien n'est déplacé ni enregistré. Chaque email analysé est un appel au modèle, compté dans les
          coûts.
        </p>
        {preview?.length === 0 && (
          <p className="muted">La boîte de réception est vide : rien à prévisualiser.</p>
        )}
        {preview && preview.length > 0 && (
          <ul className="preview-list">
            {preview.map((p) => (
              <li key={`${p.date}|${p.from}|${p.subject}`}>
                <span className="subject">
                  <strong>{p.subject || "(sans sujet)"}</strong>
                  <span className="muted small">{p.from}</span>
                </span>
                <span className={`dest ${p.error ? "failed" : p.action?.kind === "stay" ? "stay" : "move"}`}>
                  {p.error
                    ? "Échec"
                    : p.action?.kind === "move"
                      ? `→ ${p.action.folder.join("/")}`
                      : p.action?.kind === "stay" && p.action.reason === "uncertain"
                        ? "À vérifier"
                        : "Reste en vue"}
                </span>
                <span className="muted small why-line">{p.error ?? p.justification}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <fieldset className="mode-cards" aria-label="Mode de tri">
        {SORT_MODES.map((m) => (
          <label key={m} className={mode === m ? "mode-card selected" : "mode-card"}>
            <input type="radio" name="mode" value={m} checked={mode === m} onChange={() => setMode(m)} />
            <strong>
              {SORT_MODE_LABELS[m]}
              {m === "simulation" && <span className="pill sim">Conseillé pour commencer</span>}
            </strong>
            <span className="muted small">{SORT_MODE_HELP[m]}</span>
          </label>
        ))}
      </fieldset>
      <p className="muted small">
        L'activation examine les emails qui arrivent à partir de maintenant. L'historique se traite plus tard,
        avec un Rattrapage depuis l'écran Boîtes.
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy}>
        {mode === "simulation"
          ? "Activer en Mode simulation"
          : mode === "review"
            ? "Activer avec validation"
            : "Activer le tri automatique"}
      </button>
    </form>
  );
}
