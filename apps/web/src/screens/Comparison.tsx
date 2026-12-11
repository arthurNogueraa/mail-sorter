import { type FormEvent, useCallback, useEffect, useState } from "react";
import { api } from "../api";

type Score = { value: number; low: number; high: number };
type ProfileResult = {
  profileId: number;
  version: number;
  name: string;
  actionAccuracy: Score;
  exactMatch: Score;
  microF1: number;
  macroF1: number;
  hierarchical: number;
  failed: number;
  cost: number;
  costComplete: boolean;
  avgLatencyMs: number;
  categories: { id: string; name: string; f1: number; support: number; absent: boolean }[];
  matrix: { cells: { expected: string; obtained: string; count: number }[] };
};
type Comparison = {
  id: number;
  status: "running" | "done" | "failed" | "cancelled" | "interrupted";
  progress: { done: number; total: number };
  error: string | null;
  createdAt: string;
  evaluated: number;
  excludedPinned: number;
  profiles: ProfileResult[];
  verdict: { kind: string; text: string; warning?: string } | null;
  treeWarnings: string[];
};
type Lite = { id: number; name: string };

const pct = (x: number) => `${Math.round(x * 100)} %`;
const f2 = (x: number) => x.toFixed(2).replace(".", ",");
/** Couleur d'une case de carte de chaleur : une seule teinte (lisible pour les daltoniens), intensité = valeur. */
const heat = (x: number) => ({
  background: `color-mix(in srgb, var(--accent) ${Math.round(x * 70)}%, var(--panel))`,
  color: x > 0.6 ? "#fff" : undefined,
});
const STATUS: Record<Comparison["status"], string> = {
  running: "en cours",
  done: "terminée",
  failed: "en échec",
  cancelled: "annulée",
  interrupted: "interrompue (relancez : les réponses déjà obtenues sont en cache)",
};

/** Comparaison de Profils sur un Jeu de données (variante C : cartes de chaleur). */
export function ComparisonPanel({ datasetId, profiles }: { datasetId: number; profiles: Lite[] }) {
  const [list, setList] = useState<Comparison[]>([]);
  const [current, setCurrent] = useState<Comparison | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const r = await api<Comparison[]>("GET", `/api/datasets/${datasetId}/comparisons`);
    setList(r.data);
    setCurrent((c) => (c ? (r.data.find((x) => x.id === c.id) ?? c) : (r.data[0] ?? null)));
  }, [datasetId]);
  useEffect(() => {
    void load();
  }, [load]);
  const running = current?.status === "running";
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => void load(), 1500);
    return () => clearInterval(t);
  }, [running, load]);

  async function start(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const chosen = f.getAll("profile").map((v) => ({ profileId: Number(v) }));
    if (chosen.length === 0) return setError("Choisissez au moins un Profil.");
    const r = await api<Comparison & { error?: string }>("POST", `/api/datasets/${datasetId}/comparisons`, {
      profiles: chosen,
    });
    if (r.status !== 202) return setError(r.data.error ?? "Comparaison impossible.");
    setError("");
    setCurrent(r.data);
    await load();
  }

  return (
    <section className="card wide" aria-label="Comparaison de Profils">
      <h2>Comparer des Profils</h2>
      <form onSubmit={start} className="row">
        <fieldset className="row">
          <legend>Profils (Version courante)</legend>
          {profiles.map((p) => (
            <label key={p.id} className="check">
              <input type="checkbox" name="profile" value={p.id} />
              {p.name}
            </label>
          ))}
        </fieldset>
        <button type="submit" disabled={running}>
          Lancer la Comparaison
        </button>
      </form>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {list.length > 1 && (
        <label>
          Comparaison affichée
          <select
            value={current?.id}
            onChange={(e) => setCurrent(list.find((c) => c.id === Number(e.target.value)) ?? null)}
          >
            {list.map((c) => (
              <option key={c.id} value={c.id}>
                {new Date(c.createdAt).toLocaleString("fr-FR")} · {STATUS[c.status]}
              </option>
            ))}
          </select>
        </label>
      )}
      {current && <Results c={current} />}
    </section>
  );
}

function Results({ c }: { c: Comparison }) {
  const [matrixOf, setMatrixOf] = useState(0);
  if (c.status === "running") {
    return (
      <p role="status" aria-label="Progression de la Comparaison">
        En cours : {c.progress.done} / {c.progress.total} réponses{" "}
        <progress max={c.progress.total || 1} value={c.progress.done} />
      </p>
    );
  }
  const shown = c.profiles[matrixOf];
  const expected = [...new Set(shown?.matrix.cells.map((x) => x.expected))];
  const obtained = [...new Set(shown?.matrix.cells.map((x) => x.obtained))];
  const maxCell = Math.max(1, ...(shown?.matrix.cells.map((x) => x.count) ?? [1]));
  return (
    <div>
      {c.verdict && (
        <p
          className={c.verdict.kind === "winner" ? "verdict" : "verdict muted"}
          role="status"
          aria-label="Verdict"
        >
          {c.verdict.text}
        </p>
      )}
      {c.verdict?.warning && <p className="error small">{c.verdict.warning}</p>}
      <p className="muted small">
        {c.evaluated} emails étiquetés évalués
        {c.excludedPinned ? ` · ${c.excludedPinned} Exemple(s) épinglé(s) exclu(s)` : ""} · Comparaison{" "}
        {STATUS[c.status]}
        {c.error ? ` · dernière erreur : ${c.error}` : ""}
      </p>
      {c.treeWarnings.map((w) => (
        <p key={w} className="error small">
          Arbres de Catégories différents : {w} La comparaison porte sur l'Action ; ces Catégories sont
          grisées.
        </p>
      ))}
      <div className="sheet">
        <table aria-label="Scores par Profil">
          <thead>
            <tr>
              <th>Profil</th>
              <th>Exactitude de l'Action (IC 95 %)</th>
              <th>Exact match</th>
              <th>Micro-F1</th>
              <th>Macro-F1</th>
              <th>Score hiérarchique</th>
              <th>Échecs</th>
              <th>Coût</th>
              <th>Latence moyenne</th>
            </tr>
          </thead>
          <tbody>
            {c.profiles.map((p) => (
              <tr key={`${p.profileId}-${p.version}`}>
                <td>
                  {p.name} <span className="muted small">v{p.version}</span>
                </td>
                <td>
                  <strong>{pct(p.actionAccuracy.value)}</strong>{" "}
                  <span className="muted small">
                    [{pct(p.actionAccuracy.low)} ; {pct(p.actionAccuracy.high)}]
                  </span>
                </td>
                <td>{pct(p.exactMatch.value)}</td>
                <td>{f2(p.microF1)}</td>
                <td>{f2(p.macroF1)}</td>
                <td>{f2(p.hierarchical)}</td>
                <td>{p.failed}</td>
                <td>
                  {p.cost.toFixed(4)} ${p.costComplete ? "" : " (incomplet)"}
                </td>
                <td>{p.avgLatencyMs} ms</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3>F1 par Catégorie</h3>
      <div className="sheet">
        <table aria-label="F1 par Catégorie et par Profil">
          <thead>
            <tr>
              <th>Catégorie</th>
              {c.profiles.map((p) => (
                <th key={`${p.profileId}-${p.version}`}>{p.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(c.profiles[0]?.categories ?? []).map((cat) => (
              <tr key={cat.id}>
                <td>
                  {cat.name} <span className="muted small">({cat.support})</span>
                </td>
                {c.profiles.map((p) => {
                  const x = p.categories.find((y) => y.id === cat.id);
                  return x?.absent ? (
                    <td
                      key={`${p.profileId}-${p.version}`}
                      className="absent"
                      title="Catégorie absente de ce Profil"
                    >
                      —
                    </td>
                  ) : (
                    <td key={`${p.profileId}-${p.version}`} style={heat(x?.f1 ?? 0)}>
                      {f2(x?.f1 ?? 0)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {shown && (
        <>
          <h3>Action attendue × Action obtenue</h3>
          <label>
            Profil
            <select
              aria-label="Profil de la matrice"
              value={matrixOf}
              onChange={(e) => setMatrixOf(Number(e.target.value))}
            >
              {c.profiles.map((p, i) => (
                <option key={`${p.profileId}-${p.version}`} value={i}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <div className="sheet">
            <table aria-label="Matrice des Actions">
              <thead>
                <tr>
                  <th>Attendue ↓ / obtenue →</th>
                  {obtained.map((o) => (
                    <th key={o}>{o}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {expected.map((e) => (
                  <tr key={e}>
                    <th>{e}</th>
                    {obtained.map((o) => {
                      const n =
                        shown.matrix.cells.find((x) => x.expected === e && x.obtained === o)?.count ?? 0;
                      return (
                        <td
                          key={o}
                          style={n ? heat(n / maxCell) : undefined}
                          className={e === o ? "diagonal" : ""}
                        >
                          {n || ""}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
