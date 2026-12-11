import { type FormEvent, useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { type ActionView, describeAction, formatDate, STATUS_LABELS } from "../format";
import { AddToDataset } from "./Bench";

type Decision = {
  id: number;
  mailbox: { id: number; name: string };
  subject: string;
  from: string;
  status: string;
  retained: { id: string; path: string }[];
  action: ActionView;
  createdAt: string;
};
type Detail = Decision & {
  scores: Record<string, number>;
  justification: string;
  profileVersion: number;
  model: string | null;
  error: string | null;
  durationMs: number;
  destination: string | null;
  prompt: { system: string | null; user: string | null };
};

export function JournalScreen() {
  const [mailboxes, setMailboxes] = useState<{ id: number; name: string }[]>([]);
  const [rows, setRows] = useState<Decision[]>([]);
  const [query, setQuery] = useState("");
  const [detail, setDetail] = useState<Detail | null>(null);

  const load = useCallback(async (q: string) => {
    setRows((await api<Decision[]>("GET", `/api/decisions${q ? `?${q}` : ""}`)).data);
  }, []);
  useEffect(() => {
    void api<{ id: number; name: string }[]>("GET", "/api/mailboxes").then((r) => setMailboxes(r.data));
    void load("");
  }, [load]);

  function filter(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const params = new URLSearchParams();
    for (const [k, v] of new FormData(e.currentTarget)) if (String(v).trim()) params.set(k, String(v).trim());
    const q = params.toString();
    setQuery(q);
    void load(q);
  }
  async function open(id: number) {
    setDetail((await api<Detail>("GET", `/api/decisions/${id}`)).data);
  }

  return (
    <>
      <h1>Journal des décisions</h1>
      <form className="card wide filters" onSubmit={filter} aria-label="Filtres du journal">
        <div className="grid2">
          <label>
            Boîte
            <select name="mailboxId" aria-label="Boîte">
              <option value="">Toutes</option>
              {mailboxes.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Statut
            <select name="status" aria-label="Statut">
              <option value="">Tous</option>
              {Object.entries(STATUS_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Catégorie (identifiant)
            <input name="category" placeholder="ex. pro_factures" />
          </label>
          <label>
            Action (premier dossier, ou « stay »)
            <input name="action" placeholder="ex. Newsletters" />
          </label>
          <label>
            Du
            <input name="from" type="date" />
          </label>
          <label>
            Au
            <input name="to" type="date" />
          </label>
        </div>
        <label>
          Recherche (expéditeur ou sujet)
          <input name="q" />
        </label>
        <div className="row">
          <button type="submit">Filtrer</button>
          {query && <span className="muted small">Filtres actifs</span>}
        </div>
      </form>

      <table className="journal" aria-label="Décisions">
        <thead>
          <tr>
            <th>Date</th>
            <th>Boîte</th>
            <th>Email</th>
            <th>Catégories</th>
            <th>Action</th>
            <th>Statut</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((d) => (
            <tr key={d.id}>
              <td>{formatDate(d.createdAt)}</td>
              <td>{d.mailbox.name}</td>
              <td>
                <button type="button" className="link" onClick={() => open(d.id)}>
                  {d.subject}
                </button>
                <div className="muted small">{d.from}</div>
              </td>
              <td>{d.retained.map((r) => r.path).join(", ") || "—"}</td>
              <td>{describeAction(d.action)}</td>
              <td>{STATUS_LABELS[d.status] ?? d.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p className="muted">Aucune décision.</p>}
      {detail && (
        <DecisionDetail
          detail={detail}
          onChanged={async () => {
            await open(detail.id);
            await load(query);
          }}
        />
      )}
    </>
  );
}

function DecisionDetail({ detail, onChanged }: { detail: Detail; onChanged: () => Promise<void> }) {
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState("");
  const [undone, setUndone] = useState(false);
  async function undo() {
    const r = await api<{ ok?: boolean; error?: string }>("POST", `/api/decisions/${detail.id}/undo`);
    setConfirm(false);
    setUndone(r.status === 200);
    setMessage(
      r.status === 200
        ? "Action annulée : l'email est revenu dans son dossier d'origine."
        : `Échec : ${r.data.error}`,
    );
    await onChanged();
  }
  return (
    <section className="card wide" aria-label="Détail de la décision">
      <h2>{detail.subject}</h2>
      <p className="muted">
        {detail.mailbox.name} · {detail.from} · Version {detail.profileVersion} du Profil ·{" "}
        {detail.model ?? "—"} · {detail.durationMs} ms · {STATUS_LABELS[detail.status] ?? detail.status}
      </p>
      <p>Catégories retenues : {detail.retained.map((r) => r.path).join(", ") || "aucune"}</p>
      <p>Action : {describeAction(detail.action)}</p>
      {detail.destination && <p className="muted small">Rangé dans : {detail.destination}</p>}
      {detail.justification && <p>Justification : {detail.justification}</p>}
      {detail.error && <p className="error">Erreur : {detail.error}</p>}
      <h3>Scores</h3>
      <ul className="models">
        {Object.entries(detail.scores)
          .sort((a, b) => b[1] - a[1])
          .map(([id, score]) => (
            <li key={id}>
              <code>{id}</code> {score.toFixed(2)}
            </li>
          ))}
      </ul>
      {detail.prompt.system && (
        <section aria-label="Prompt système">
          <h3>Prompt système</h3>
          <pre className="prompt">{detail.prompt.system}</pre>
        </section>
      )}
      {detail.prompt.user && (
        <section aria-label="Message envoyé">
          <h3>Message envoyé</h3>
          <pre className="prompt">{detail.prompt.user}</pre>
        </section>
      )}
      {detail.status === "applied" && (
        <div className="row">
          {confirm ? (
            <>
              <button type="button" className="danger" onClick={undo}>
                Confirmer l'Annulation
              </button>
              <button type="button" className="secondary" onClick={() => setConfirm(false)}>
                Garder
              </button>
            </>
          ) : (
            <button type="button" className="secondary" onClick={() => setConfirm(true)}>
              Annuler l'Action
            </button>
          )}
        </div>
      )}
      {message && <p role="status">{message}</p>}
      {/* Après une Annulation, l'UI propose la correction dans le Banc d'essai. */}
      <AddToDataset
        key={`${detail.id}-${undone}`}
        decisionId={detail.id}
        correction={undone || detail.status === "undone"}
      />
    </section>
  );
}
