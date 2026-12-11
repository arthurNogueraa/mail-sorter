import { count } from "@mail-sorter/core";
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

type CostLine = { key: string; label: string; cost: number; calls: number };
type Costs = {
  total: number;
  unpricedCalls: number;
  byMailbox: CostLine[];
  byProfile: CostLine[];
  byProvider: CostLine[];
};
const dollars = (n: number) =>
  `${n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} $`;

function CostTable({ title, lines }: { title: string; lines: CostLine[] }) {
  if (lines.length === 0) return null;
  return (
    <table aria-label={title}>
      <thead>
        <tr>
          <th>{title}</th>
          <th>Appels</th>
          <th>Coût</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((l) => (
          <tr key={l.key}>
            <td>{l.label}</td>
            <td>{l.calls}</td>
            <td>{dollars(l.cost)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function DashboardScreen() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [costs, setCosts] = useState<Costs | null>(null);
  useEffect(() => {
    const load = () => {
      void api<Dashboard>("GET", "/api/dashboard").then((r) => setData(r.data));
      void api<Costs>("GET", "/api/costs").then((r) => setCosts(r.data));
    };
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
      {costs && (
        <section className="card wide" aria-label="Coûts du mois">
          <h2>Coût du mois : {dollars(costs.total)}</h2>
          {costs.unpricedCalls > 0 && (
            <p className="muted small">
              {count(costs.unpricedCalls, "appel sans prix", "appels sans prix")} : renseignez les prix des
              modèles dans Fournisseurs.
            </p>
          )}
          <div className="cards">
            <CostTable title="Par Fournisseur" lines={costs.byProvider} />
            <CostTable title="Par Boîte" lines={costs.byMailbox} />
            <CostTable title="Par Profil" lines={costs.byProfile} />
          </div>
        </section>
      )}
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
