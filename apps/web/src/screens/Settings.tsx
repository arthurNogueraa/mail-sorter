import { type FormEvent, useEffect, useState } from "react";
import { api } from "../api";
import { AutostartSetting } from "./Autostart";
import { BackupSection } from "./Backup";
import { UpdatesSetting } from "./Updates";

type General = {
  timezone: string;
  journalRetentionDays: number;
  logLevel: "debug" | "info" | "warn" | "error";
};
type AlertSettings = {
  webhook: { configured: boolean; masked: string };
  summary: { enabled: boolean; hour: number };
};

/** Réglages de l'application : fuseau, rétention du journal, niveau des logs, alertes par webhook, résumé quotidien. */
export function SettingsScreen({
  totp,
  desktop = false,
  onRestored,
}: {
  totp: boolean;
  desktop?: boolean;
  onRestored: () => void;
}) {
  const [general, setGeneral] = useState<General | null>(null);
  const [alerts, setAlerts] = useState<AlertSettings | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    void api<General>("GET", "/api/settings/general").then((r) => setGeneral(r.data));
    void api<AlertSettings>("GET", "/api/settings/alerts").then((r) => setAlerts(r.data));
  }, []);
  if (!general || !alerts) return <p className="muted">Chargement…</p>;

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
      <h1>Réglages</h1>
      {message && <p role="status">{message}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <form className="card wide" aria-label="Réglages généraux" onSubmit={saveGeneral}>
        <h2>Général</h2>
        <label>
          Fuseau horaire
          <input name="timezone" defaultValue={general.timezone} required />
        </label>
        <label>
          Rétention du journal (jours)
          <input
            name="retention"
            type="number"
            min={7}
            max={3650}
            defaultValue={general.journalRetentionDays}
          />
        </label>
        <label>
          Niveau des logs du serveur
          <select name="logLevel" defaultValue={general.logLevel}>
            <option value="debug">Détaillé (debug)</option>
            <option value="info">Normal (info)</option>
            <option value="warn">Avertissements (warn)</option>
            <option value="error">Erreurs seulement (error)</option>
          </select>
        </label>
        <button type="submit">Enregistrer</button>
      </form>
      <form className="card wide" aria-label="Alertes" onSubmit={saveAlerts}>
        <h2>Alertes et résumé quotidien</h2>
        <p className="muted small">
          Les alertes et le résumé partent vers un webhook (JSON générique, avec un champ « text » prêt à
          afficher) : n'importe quel outil d'automatisation ou de messagerie peut les recevoir. Au plus une
          alerte par heure et par problème.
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
          <input name="summaryHour" type="number" min={0} max={23} defaultValue={alerts.summary.hour} />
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
      {desktop && <AutostartSetting />}
      <UpdatesSetting />
      <BackupSection totp={totp} desktop={desktop} onRestored={onRestored} />
    </>
  );
}
