import { useEffect, useState } from "react";
import { api } from "../api";
import { type ActionView, describeAction, formatDate, STATUS_LABELS } from "../format";

type Dashboard = {
  mailboxes: {
    id: number;
    name: string;
    profile: { id: number; name: string } | null;
    mode: "simulation" | "réel";
    lastPassageAt: string | null;
    nextRunAt: string | null;
    alerts: string[];
  }[];
  today: { sorted: number; keptInPlace: number; simulated: number; failed: number };
  latest: {
    id: number;
    subject: string;
    from: string;
    status: string;
    action: ActionView;
    mailbox: { name: string };
  }[];
};

export function DashboardScreen() {
  const [data, setData] = useState<Dashboard | null>(null);
  useEffect(() => {
    const load = () => void api<Dashboard>("GET", "/api/dashboard").then((r) => setData(r.data));
    load();
    // Le tri tourne en arrière-plan : rafraîchissement régulier.
    const timer = setInterval(load, 30_000);
    return () => clearInterval(timer);
  }, []);
  if (!data) return <p className="muted">Chargement…</p>;
  const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
  return (
    <>
      <h1>Tableau de bord</h1>
      <section className="card wide" aria-label="Aujourd'hui">
        <h2>Aujourd'hui</h2>
        <div className="counters">
          <span>{plural(data.today.sorted, "rangé", "rangés")}</span>
          <span>{plural(data.today.keptInPlace, "laissé en place", "laissés en place")}</span>
          <span>{plural(data.today.simulated, "simulé", "simulés")}</span>
          <span className={data.today.failed ? "error" : ""}>
            {plural(data.today.failed, "en échec", "en échec")}
          </span>
        </div>
      </section>
      {data.mailboxes.length === 0 && (
        <p className="muted">
          Aucune Boîte pour l'instant. <a href="#/boites">Ajouter une Boîte</a>
        </p>
      )}
      <div className="cards">
        {data.mailboxes.map((m) => (
          <section key={m.id} className="card" aria-label={m.name}>
            <h2>{m.name}</h2>
            <p>{m.mode === "simulation" ? "Mode simulation" : "Mode réel"}</p>
            <p className="muted">Profil : {m.profile?.name ?? "aucun"}</p>
            <p className="muted small">
              Dernier Passage : {formatDate(m.lastPassageAt)} · Prochain : {formatDate(m.nextRunAt)}
            </p>
            {m.alerts.length > 0 && (
              <ul className="alerts">
                {m.alerts.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
      <section className="card wide" aria-label="Dernières décisions">
        <h2>Dernières décisions</h2>
        {data.latest.length === 0 ? (
          <p className="muted">Aucune décision aujourd'hui.</p>
        ) : (
          <ul className="models">
            {data.latest.map((d) => (
              <li key={d.id}>
                <strong>{d.subject}</strong>
                <span className="muted small">
                  {d.mailbox.name} · {d.from} · {describeAction(d.action)} ·{" "}
                  {STATUS_LABELS[d.status] ?? d.status}
                </span>
              </li>
            ))}
          </ul>
        )}
        <a href="#/journal">Voir tout le journal</a>
      </section>
    </>
  );
}
