import { count } from "@mail-sorter/core";
import { useCallback, useEffect, useState } from "react";
import { api, listOf } from "../api";
import { Skeleton } from "../loading";

type FailedEmail = {
  mailbox: { id: number; name: string };
  emailKey: string;
  subject: string;
  from: string;
  status: "failed" | "abandoned";
  attempts: number;
  error: string | null;
};
type MailboxLite = {
  id: number;
  name: string;
  state: { status: "active" } | { status: "paused"; reason: string };
  backoff: { failures: number; until: string | null };
};

/** Ce qui demande l'attention : Boîtes en pause et emails en échec (relance manuelle). */
export function SurveillanceScreen() {
  const [failed, setFailed] = useState<FailedEmail[] | null>(null);
  const [boxes, setBoxes] = useState<MailboxLite[] | null>(null);
  const [alerts, setAlerts] = useState<{ key: string; severity: string; message: string }[]>([]);
  const [message, setMessage] = useState("");
  const load = useCallback(async () => {
    const [f, b] = await Promise.all([
      api<FailedEmail[]>("GET", "/api/failed-emails"),
      api<MailboxLite[]>("GET", "/api/mailboxes"),
    ]);
    setFailed(listOf<FailedEmail>(f.data));
    setBoxes(listOf<MailboxLite>(b.data));
    setAlerts(
      listOf((await api<{ key: string; severity: string; message: string }[]>("GET", "/api/alerts")).data),
    );
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function retry(e: FailedEmail) {
    setMessage(`Relance de « ${e.subject} »…`);
    const r = await api<{ decided?: number; error?: string }>("POST", "/api/failed-emails/retry", {
      mailboxId: e.mailbox.id,
      emailKey: e.emailKey,
    });
    setMessage(
      r.status === 200 ? `Relance terminée (${r.data.decided ?? 0} classé).` : `Échec : ${r.data.error}`,
    );
    await load();
  }
  async function resume(m: MailboxLite) {
    await api("POST", `/api/mailboxes/${m.id}/resume`);
    setMessage(`Boîte « ${m.name} » reprise.`);
    await load();
  }

  const paused = (boxes ?? []).filter((m) => m.state.status === "paused");
  const waiting = (boxes ?? []).filter((m) => m.state.status === "active" && m.backoff.until);
  return (
    <>
      <h1>À surveiller</h1>
      {message && <p role="status">{message}</p>}
      <section className="card wide" aria-label="Alertes en cours">
        <h2>Alertes en cours</h2>
        {alerts.length === 0 ? (
          <p className="muted">Aucune alerte.</p>
        ) : (
          <ul>
            {alerts.map((a) => (
              <li key={a.key} className={a.severity === "error" ? "error" : ""}>
                {a.message}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="card wide" aria-label="Boîtes en pause">
        <h2>Boîtes en pause</h2>
        {paused.length === 0 ? (
          <p className="muted">Aucune Boîte en pause.</p>
        ) : (
          <ul className="models">
            {paused.map((m) => (
              <li key={m.id}>
                <strong>{m.name}</strong>
                <span className="muted small">{m.state.status === "paused" ? m.state.reason : ""}</span>
                <button
                  type="button"
                  className="small"
                  aria-label={`Reprendre ${m.name}`}
                  onClick={() => resume(m)}
                >
                  Reprendre
                </button>
              </li>
            ))}
          </ul>
        )}
        {waiting.length > 0 && (
          <p className="muted small">
            En attente après une surcharge :{" "}
            {waiting
              .map(
                (m) =>
                  `${m.name} (${count(m.backoff.failures, "échec", "échecs")}, reprise ${new Date(m.backoff.until ?? "").toLocaleTimeString("fr-FR")})`,
              )
              .join(", ")}
          </p>
        )}
      </section>
      <section className="card wide" aria-label="Emails en échec">
        <h2>Emails en échec</h2>
        {failed === null ? (
          <Skeleton rows={3} />
        ) : failed.length === 0 ? (
          <p className="muted">Aucun email en échec.</p>
        ) : (
          <ul className="models">
            {(failed ?? []).map((e) => (
              <li key={`${e.mailbox.id}-${e.emailKey}`}>
                <strong>{e.subject}</strong>
                <span className="muted small">
                  {e.mailbox.name} · {e.status === "abandoned" ? "abandonné" : "en cours de réessai"} ·{" "}
                  {e.attempts} essai{e.attempts > 1 ? "s" : ""} · {e.error ?? ""}
                </span>
                <button type="button" className="small" onClick={() => retry(e)}>
                  Relancer
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
