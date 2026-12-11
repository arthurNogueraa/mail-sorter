import { count } from "@mail-sorter/core";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { api } from "../api";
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
type ModelOption = { id: string; selectable: boolean };
type MailboxLite = { id: number; name: string; active: boolean; profile: { id: number } | null };

const STATUS = { done: "fait", skipped: "passé", todo: "à faire" } as const;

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
  if (!state) return <p className="muted">Chargement…</p>;

  async function post(path: string, body?: unknown) {
    const r = await api<OnboardingState>("POST", path, body);
    setState(r.data);
    setShown(r.data.current);
    onChange();
  }
  async function afterProvider() {
    // Test de la clé et de l'adresse : la liste des modèles de décision doit se charger.
    const providers = (await api<ProviderLite[]>("GET", "/api/providers")).data;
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

  return (
    <>
      <h1>Premiers pas</h1>
      <ol className="steps" aria-label="Étapes">
        {state.steps.map((s) => (
          <li key={s.id} aria-current={s.id === shown ? "step" : undefined} className={s.status}>
            <button
              type="button"
              className="link"
              onClick={() => setShown(s.id)}
              disabled={s.id === "account"}
            >
              {s.label}
            </button>{" "}
            <span className="muted small">({STATUS[s.status]})</span>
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
      {message && <p role="status">{message}</p>}
      {state.complete ? (
        <section className="card wide" aria-label="Terminé">
          <h2>C'est prêt</h2>
          <p>
            Votre Boîte est triée en Mode simulation : les décisions apparaissent dans le journal sans
            qu'aucun email ne soit déplacé. Quittez le Mode simulation depuis l'écran Boîtes quand elles vous
            conviennent.
          </p>
          <div className="row">
            <a href="#/journal">Voir le journal</a>
            <button
              type="button"
              className="secondary"
              onClick={() => post("/api/onboarding/dismiss").then(() => (window.location.hash = "#/"))}
            >
              Fermer l'assistant
            </button>
          </div>
        </section>
      ) : (
        <>
          {shown === "provider" && <ProviderForm provider={null} onDone={afterProvider} />}
          {shown === "mailbox" && <MailboxForm mailbox={null} onDone={load} />}
          {shown === "profile" && <ProfileStep onDone={load} />}
          {shown === "activation" && <ActivationStep onDone={load} />}
          <div className="row">
            {shown && shown !== "account" && state.steps.find((s) => s.id === shown)?.status === "todo" && (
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
              className="secondary"
              onClick={() => post("/api/onboarding/dismiss").then(() => (window.location.hash = "#/"))}
            >
              Terminer plus tard
            </button>
          </div>
        </>
      )}
    </>
  );
}

function ProfileStep({ onDone }: { onDone: () => void }) {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [providers, setProviders] = useState<ProviderLite[]>([]);
  const [providerId, setProviderId] = useState<number | null>(null);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    void api<Template[]>("GET", "/api/profile-templates").then((r) => setTemplates(r.data));
    void api<ProviderLite[]>("GET", "/api/providers").then((r) => {
      setProviders(r.data);
      setProviderId(r.data[0]?.id ?? null);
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
      <h2>Profil</h2>
      <fieldset>
        <legend>Modèle de Profil</legend>
        {templates.map((t, i) => (
          <label key={t.id} className="check">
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
              {m.id}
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

function ActivationStep({ onDone }: { onDone: () => void }) {
  const [mailboxes, setMailboxes] = useState<MailboxLite[]>([]);
  const [profiles, setProfiles] = useState<{ id: number; name: string }[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void api<MailboxLite[]>("GET", "/api/mailboxes").then((r) => setMailboxes(r.data));
    void api<{ id: number; name: string }[]>("GET", "/api/profiles").then((r) => setProfiles(r.data));
  }, []);
  if (mailboxes.length === 0 || profiles.length === 0) {
    return <p className="muted">Il faut une Boîte et un Profil pour activer le tri.</p>;
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const id = Number(f.get("mailbox"));
    setBusy(true);
    // Toujours en Mode simulation d'abord : rien n'est déplacé tant que l'admin n'a pas vu les décisions.
    await api("PATCH", `/api/mailboxes/${id}`, { profileId: Number(f.get("profile")), simulation: true });
    const r = await api<{ error?: string }>("POST", `/api/mailboxes/${id}/activate`);
    setBusy(false);
    if (r.status !== 200) return setError(r.data.error ?? "Activation impossible.");
    onDone();
  }
  return (
    <form className="card wide" aria-label="Activation" onSubmit={submit}>
      <h2>Activation en Mode simulation</h2>
      <p className="muted">
        Seuls les emails qui arriveront à partir de maintenant seront examinés. L'historique se traite plus
        tard, avec un Rattrapage.
      </p>
      <label>
        Boîte
        <select name="mailbox">
          {mailboxes.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Profil
        <select name="profile">
          {profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy}>
        Activer en Mode simulation
      </button>
    </form>
  );
}
