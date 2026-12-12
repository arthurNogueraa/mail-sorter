import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { api } from "../api";
import { LoadingPanel } from "../loading";
import { setShowImprovement, useShowImprovement } from "../preferences";
import { readTheme, saveTheme, type ThemeChoice } from "../theme";
import { AutostartSetting } from "./Autostart";
import { BackupSection } from "./Backup";
import { McpSection } from "./Mcp";
import { Providers } from "./Providers";
import { UpdatesSetting } from "./Updates";

/** Sections des Réglages, chacune à son adresse (liens partageables, retour arrière du navigateur). */
export const SETTINGS_SECTIONS = [
  { hash: "#/reglages", label: "Général" },
  { hash: "#/reglages/alertes", label: "Alertes" },
  { hash: "#/fournisseurs", label: "Fournisseurs et coûts" },
  { hash: "#/securite", label: "Sécurité" },
  { hash: "#/reglages/ia", label: "Connexions IA" },
  { hash: "#/reglages/sauvegarde", label: "Sauvegarde" },
  { hash: "#/reglages/mises-a-jour", label: "Mises à jour" },
] as const;

const HOURS = [...Array(24).keys()];

export const isSettingsHash = (hash: string) => SETTINGS_SECTIONS.some((s) => s.hash === hash);

/** Fuseaux proposés : ceux du navigateur, avec le fuseau enregistré même s'il n'y figure pas. */
function timezones(current: string): string[] {
  const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  return all.includes(current) ? all : [current, ...all];
}

type General = {
  timezone: string;
  journalRetentionDays: number;
  logLevel: "debug" | "info" | "warn" | "error";
};
type AlertSettings = {
  webhook: { configured: boolean; masked: string };
  summary: { enabled: boolean; hour: number };
};

/** Réglages : en-tête, navigation entre sections, puis la section demandée par l'adresse. */
export function SettingsScreen({
  hash,
  totp,
  desktop = false,
  onRestored,
  security,
}: {
  hash: string;
  totp: boolean;
  desktop?: boolean;
  onRestored: () => void;
  security: ReactNode;
}) {
  return (
    <div className="settings">
      <header className="page-head">
        <div>
          <h1>Réglages</h1>
          <p className="muted">
            Tout ce qui concerne l'application elle-même ; le tri se règle dans les Règles de tri.
          </p>
        </div>
      </header>
      <nav className="settings-nav" aria-label="Sections des Réglages">
        {SETTINGS_SECTIONS.map((s) => (
          <a key={s.hash} href={s.hash} aria-current={hash === s.hash ? "page" : undefined}>
            {s.label}
          </a>
        ))}
      </nav>
      <div className="settings-body">
        {hash === "#/reglages/alertes" ? (
          <AlertsSection />
        ) : hash === "#/fournisseurs" ? (
          <Providers />
        ) : hash === "#/securite" ? (
          security
        ) : hash === "#/reglages/ia" ? (
          <McpSection />
        ) : hash === "#/reglages/sauvegarde" ? (
          <BackupSection totp={totp} desktop={desktop} onRestored={onRestored} />
        ) : hash === "#/reglages/mises-a-jour" ? (
          <UpdatesSetting />
        ) : (
          <GeneralSection desktop={desktop} />
        )}
      </div>
    </div>
  );
}

function GeneralSection({ desktop }: { desktop: boolean }) {
  const [general, setGeneral] = useState<General | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    void api<General>("GET", "/api/settings/general").then((r) => setGeneral(r.data));
  }, []);
  if (!general) return <LoadingPanel />;

  async function saveGeneral(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const r = await api<General & { error?: string }>("PUT", "/api/settings/general", {
      timezone: String(f.get("timezone")),
      journalRetentionDays: Number(f.get("retention")),
      logLevel: String(f.get("logLevel")),
    });
    if (r.status !== 200) return setError(r.data.error ?? "Enregistrement impossible.");
    setError("");
    setGeneral(r.data);
    setMessage("Réglages généraux enregistrés.");
  }
  return (
    <>
      {message && <p role="status">{message}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <AppearanceCard />
      <ImprovementCard />
      <form className="card wide" aria-label="Réglages généraux" onSubmit={saveGeneral}>
        <h2>Général</h2>
        <label>
          Fuseau horaire
          <select name="timezone" defaultValue={general.timezone} required>
            {timezones(general.timezone).map((z) => (
              <option key={z} value={z}>
                {z.replaceAll("_", " ")}
              </option>
            ))}
          </select>
          <span className="field-help">Les heures de tri, de résumé et de l'Activité suivent ce fuseau.</span>
        </label>
        <label>
          Conserver l'historique des décisions (jours)
          <input
            name="retention"
            type="number"
            min={7}
            max={3650}
            defaultValue={general.journalRetentionDays}
          />
          <span className="field-help">
            Au-delà, les décisions et le message envoyé au modèle sont effacés.
          </span>
        </label>
        <label>
          Détail du journal technique
          <select name="logLevel" defaultValue={general.logLevel}>
            <option value="debug">Très détaillé (dépannage)</option>
            <option value="info">Normal</option>
            <option value="warn">Avertissements seulement</option>
            <option value="error">Erreurs seulement</option>
          </select>
          <span className="field-help">Journal du serveur, utile pour diagnostiquer un problème.</span>
        </label>
        <button type="submit">Enregistrer</button>
      </form>
      {desktop && <AutostartSetting />}
    </>
  );
}

function AlertsSection() {
  const [alerts, setAlerts] = useState<AlertSettings | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    void api<AlertSettings>("GET", "/api/settings/alerts").then((r) => setAlerts(r.data));
  }, []);
  if (!alerts) return <LoadingPanel />;
  async function saveAlerts(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const url = String(f.get("webhookUrl") ?? "").trim();
    const r = await api<AlertSettings & { error?: string }>("PUT", "/api/settings/alerts", {
      ...(url ? { webhookUrl: url } : {}),
      summary: { enabled: f.get("summaryEnabled") === "on", hour: Number(f.get("summaryHour")) },
    });
    if (r.status !== 200) return setError(r.data.error ?? "Enregistrement impossible.");
    setError("");
    setAlerts(r.data);
    (form.elements.namedItem("webhookUrl") as HTMLInputElement).value = "";
    setMessage("Réglages des alertes enregistrés.");
  }
  async function removeWebhook() {
    setAlerts((await api<AlertSettings>("PUT", "/api/settings/alerts", { webhookUrl: null })).data);
    setMessage("Webhook supprimé.");
  }
  async function testWebhook() {
    const r = (
      await api<{ ok: boolean; status?: number; error?: string }>("POST", "/api/alerts/webhook/test")
    ).data;
    setMessage(
      r.ok
        ? `Test envoyé : le webhook a répondu ${r.status}.`
        : `Échec du test : ${r.error ?? `réponse ${r.status}`}`,
    );
  }

  return (
    <>
      {message && <p role="status">{message}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <form className="card wide" aria-label="Alertes" onSubmit={saveAlerts}>
        <h2>Alertes et résumé quotidien</h2>
        <p className="muted">
          Soyez prévenu quand quelque chose bloque le tri (au plus une alerte par heure et par problème), et
          recevez chaque jour un résumé de l'activité. Les messages partent vers une adresse web (webhook) :
          Slack, Discord, ntfy, n8n ou tout outil qui accepte du JSON (champ « text » prêt à afficher).
        </p>
        <p>
          Webhook :{" "}
          {alerts.webhook.configured ? (
            <code>{alerts.webhook.masked}</code>
          ) : (
            <span className="muted">aucun</span>
          )}
        </p>
        <label>
          {alerts.webhook.configured ? "Remplacer l'adresse du webhook" : "Adresse du webhook"}
          <input name="webhookUrl" type="url" placeholder="https://…" autoComplete="off" />
        </label>
        <label className="check">
          <input name="summaryEnabled" type="checkbox" defaultChecked={alerts.summary.enabled} />
          Résumé quotidien (envoyé seulement s'il y a eu de l'activité)
        </label>
        <label>
          Heure du résumé
          <select name="summaryHour" defaultValue={alerts.summary.hour}>
            {HOURS.map((h) => (
              <option key={h} value={h}>
                {String(h).padStart(2, "0")} h 00
              </option>
            ))}
          </select>
        </label>
        <div className="row">
          <button type="submit">Enregistrer les alertes</button>
          {alerts.webhook.configured && (
            <>
              <button type="button" className="secondary" onClick={testWebhook}>
                Tester le webhook
              </button>
              <button type="button" className="secondary" onClick={removeWebhook}>
                Supprimer le webhook
              </button>
            </>
          )}
        </div>
      </form>
    </>
  );
}

const THEMES: { value: ThemeChoice; label: string }[] = [
  { value: "dark", label: "Sombre" },
  { value: "light", label: "Clair" },
  { value: "system", label: "Comme le système" },
];

/** Apparence : préférence de ce navigateur ou de cette app, appliquée tout de suite. */
/** Affiche ou masque la rubrique « Amélioration » de la barre latérale (réglage du serveur). */
function ImprovementCard() {
  const shown = useShowImprovement();
  const [error, setError] = useState("");
  return (
    <section className="card wide" aria-label="Rubrique Amélioration">
      <h2>Rubrique Amélioration</h2>
      <label className="switch">
        <input
          type="checkbox"
          checked={shown}
          onChange={(e) =>
            void setShowImprovement(e.target.checked).then((ok) =>
              setError(ok ? "" : "Enregistrement impossible."),
            )
          }
        />
        Afficher la rubrique Amélioration
      </label>
      <span className="field-help">
        Pistes pour affiner vos Profils, Banc d'essai et Connexions IA. Masquée, le Banc d'essai reste sous
        les Règles de tri et le tri continue à l'identique.
      </span>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function AppearanceCard() {
  const [theme, setTheme] = useState<ThemeChoice>(readTheme);
  return (
    <section className="card wide" aria-label="Apparence">
      <h2>Apparence</h2>
      <fieldset className="segmented theme-choice" aria-label="Thème">
        {THEMES.map((t) => (
          <button
            key={t.value}
            type="button"
            aria-pressed={theme === t.value}
            onClick={() => {
              saveTheme(t.value);
              setTheme(t.value);
            }}
          >
            {t.label}
          </button>
        ))}
      </fieldset>
      <span className="field-help">Sombre par défaut. Ce choix vaut pour cet appareil.</span>
    </section>
  );
}
