// Coûts du mois par Fournisseur, Boîte et Profil (affichés dans Fournisseurs, à côté des prix et budgets).
import { count } from "@mail-sorter/core";
import { useEffect, useState } from "react";
import { api } from "../api";

type CostLine = { key: string; label: string; cost: number; calls: number };
export type Costs = {
  total: number;
  unpricedCalls: number;
  byMailbox: CostLine[];
  byProfile: CostLine[];
  byProvider: CostLine[];
};

/** Montant en dollars (devise des Fournisseurs), formaté à la française. */
export const dollars = (n: number) =>
  `${n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} $`;

function CostTable({ title, lines }: { title: string; lines: CostLine[] }) {
  if (lines.length === 0) return null;
  return (
    <table className="journal" aria-label={title}>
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

export function MonthCosts() {
  const [costs, setCosts] = useState<Costs | null>(null);
  useEffect(() => {
    void api<Costs>("GET", "/api/costs").then((r) => setCosts(r.data));
  }, []);
  if (!costs) return null;
  return (
    <section className="card wide" aria-label="Coûts du mois">
      <h2>Coût du mois : {dollars(costs.total)}</h2>
      {costs.unpricedCalls > 0 && (
        <p className="muted small">
          {count(costs.unpricedCalls, "appel sans prix", "appels sans prix")} : renseignez les prix des
          modèles ci-dessous.
        </p>
      )}
      <div className="cards">
        <CostTable title="Par Fournisseur" lines={costs.byProvider} />
        <CostTable title="Par Boîte" lines={costs.byMailbox} />
        <CostTable title="Par Profil" lines={costs.byProfile} />
      </div>
    </section>
  );
}
