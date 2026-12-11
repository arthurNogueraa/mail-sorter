// Activité : l'accueil. Liste dense des emails triés, filtres (Tout, À vérifier, Rangés, Laissés en vue, En
// échec), panneau « Pourquoi » avec la justification et les scores, navigation au clavier (j/k, /, u).
// Remplace l'ancien Tableau de bord et l'ancien Journal.
import { count } from "@mail-sorter/core";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { type ActionView, formatDate, STATUS_LABELS } from "../format";
import { Icon } from "../icons";
import { useToast } from "../toast";
import { AddToDataset } from "./Bench";
import { type Costs, dollars } from "./Costs";

type Decision = {
  id: number;
  mailbox: { id: number; name: string };
  subject: string;
  from: string;
  status: string;
  retained: { id: string; path: string }[];
  scores: Record<string, number>;
  action: (ActionView & { reason?: string }) | null;
  createdAt: string;
};
type Detail = Decision & {
  justification: string;
  profileVersion: number;
  model: string | null;
  error: string | null;
  durationMs: number;
  destination: string | null;
  categoryPaths: Record<string, string>;
  prompt: { system: string | null; user: string | null };
};
type Dashboard = {
  mailboxes: {
    id: number;
    name: string;
    profile: { id: number; name: string } | null;
    mode: "simulation" | "réel";
    nextRunAt: string | null;
    alerts: string[];
  }[];
  today: { sorted: number; keptInPlace: number; simulated: number; failed: number };
};

type View = "all" | "review" | "sorted" | "kept" | "failed";
const VIEWS: { id: View; label: string }[] = [
  { id: "all", label: "Tout" },
  { id: "review", label: "À vérifier" },
  { id: "sorted", label: "Rangés" },
  { id: "kept", label: "Laissés en vue" },
  { id: "failed", label: "En échec" },
];
const viewQuery = (v: View) => (v === "all" ? "" : v === "failed" ? "status=failed" : `view=${v}`);

/** « EDF <factures@edf.fr> » → « EDF » ; une adresse seule reste telle quelle. */
const senderName = (from: string) => from.replace(/\s*<[^>]*>\s*$/, "").replace(/^"|"$/g, "") || from;

/** Où l'email est allé, en une étiquette courte. */
function destinationOf(d: Decision): {
  label: string;
  tone: "move" | "stay" | "review" | "failed" | "undone";
} {
  if (d.status === "failed") return { label: "En échec", tone: "failed" };
  if (d.status === "undone") return { label: "Annulé", tone: "undone" };
  if (d.action?.kind === "move")
    return { label: d.retained[0]?.path.split(" > ").at(-1) ?? "Rangé", tone: "move" };
  if (d.action?.kind === "stay" && d.action.reason === "uncertain")
    return { label: "À vérifier", tone: "review" };
  return { label: "Laissé en vue", tone: "stay" };
}

const confidence = (d: Decision) => Math.max(0, ...Object.values(d.scores));

function shortTime(iso: string) {
  const date = new Date(iso);
  const today = new Date().toDateString() === date.toDateString();
  return today
    ? date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

export function ActivityScreen() {
  const [view, setView] = useState<View>("all");
  const [q, setQ] = useState("");
  const [mailboxId, setMailboxId] = useState("");
  const [rows, setRows] = useState<Decision[] | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [costs, setCosts] = useState<Costs | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    const params = new URLSearchParams(viewQuery(view));
    if (q.trim()) params.set("q", q.trim());
    if (mailboxId) params.set("mailboxId", mailboxId);
    const r = await api<Decision[]>("GET", `/api/decisions?${params}`);
    setRows(r.data);
    setSelected((s) => (s && r.data.some((d) => d.id === s) ? s : (r.data[0]?.id ?? null)));
  }, [view, q, mailboxId]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    const summary = () => {
      void api<Dashboard>("GET", "/api/dashboard").then((r) => setDash(r.data));
      void api<Costs>("GET", "/api/costs").then((r) => setCosts(r.data));
    };
    summary();
    // Le tri tourne en arrière-plan : la liste et le résumé se rafraîchissent régulièrement.
    const t = setInterval(() => {
      summary();
      void load();
    }, 30_000);
    return () => clearInterval(t);
  }, [load]);

  // Clavier : j/↓ et k/↑ pour naviguer, / pour chercher. Ignoré pendant la saisie.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || t.closest("input, textarea, select, [role=dialog]")) return;
      if (!rows?.length) return;
      const i = rows.findIndex((d) => d.id === selected);
      if (e.key === "j" || e.key === "ArrowDown") {
        e.preventDefault();
        setSelected(rows[Math.min(i + 1, rows.length - 1)]?.id ?? null);
      } else if (e.key === "k" || e.key === "ArrowUp") {
        e.preventDefault();
        setSelected(rows[Math.max(i - 1, 0)]?.id ?? null);
      } else if (e.key === "/") {
        e.preventDefault();
        search.current?.focus();
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [rows, selected]);

  // La ligne choisie reste visible quand on navigue au clavier.
  useEffect(() => {
    if (selected) document.getElementById(`decision-${selected}`)?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  function submitSearch(e: FormEvent) {
    e.preventDefault();
    void load();
  }

  const mailboxes = dash?.mailboxes ?? [];
  return (
    <div className="activity">
      <header className="activity-head">
        <div>
          <h1>Activité</h1>
          {dash && (
            <p className="muted" data-testid="today-summary">
              Aujourd'hui : {count(dash.today.sorted, "rangé", "rangés")} ·{" "}
              {count(dash.today.keptInPlace, "laissé en place", "laissés en place")}
              {dash.today.simulated > 0 && ` · ${count(dash.today.simulated, "simulé", "simulés")}`}
              {dash.today.failed > 0 && ` · ${dash.today.failed} en échec`}
              {costs && ` · ${dollars(costs.total)} ce mois-ci`}
            </p>
          )}
        </div>
        {mailboxes.length > 0 && (
          <ul className="mailbox-pills" aria-label="Boîtes">
            {mailboxes.map((m) => (
              <li key={m.id} aria-label={m.name} className={m.alerts.length ? "warn" : ""}>
                <strong>{m.name}</strong>
                <span>{m.mode === "simulation" ? "Mode simulation" : "Mode réel"}</span>
                <span>Profil : {m.profile?.name ?? "aucun"}</span>
                {m.alerts.map((a) => (
                  <span key={a} className="alert-text">
                    {a}
                  </span>
                ))}
              </li>
            ))}
          </ul>
        )}
      </header>

      {dash && mailboxes.length === 0 ? (
        <section className="empty-state">
          <Icon name="inbox" size={28} />
          <h2>Aucune Boîte pour l'instant</h2>
          <p className="muted">
            Reliez une boîte email : les emails triés apparaîtront ici, avec la raison de chaque rangement.
          </p>
          <a className="button primary" href="#/boites">
            Ajouter une Boîte
          </a>
        </section>
      ) : (
        <div className="activity-body">
          <section className="activity-list" aria-label="Emails triés">
            <div className="toolbar">
              <fieldset className="segmented">
                <legend className="sr-only">Filtrer</legend>
                {VIEWS.map((v) => (
                  <button key={v.id} type="button" aria-pressed={view === v.id} onClick={() => setView(v.id)}>
                    {v.label}
                  </button>
                ))}
              </fieldset>
              <form className="row" onSubmit={submitSearch} aria-label="Rechercher">
                {mailboxes.length > 1 && (
                  <select aria-label="Boîte" value={mailboxId} onChange={(e) => setMailboxId(e.target.value)}>
                    <option value="">Toutes les Boîtes</option>
                    {mailboxes.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                )}
                <input
                  ref={search}
                  type="search"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Expéditeur ou sujet  /"
                  aria-label="Rechercher (expéditeur ou sujet)"
                />
              </form>
            </div>
            {rows?.length === 0 && <p className="muted empty-list">Aucun email dans cette vue.</p>}
            <ul className="rows">
              {rows?.map((d) => {
                const dest = destinationOf(d);
                return (
                  <li key={d.id} id={`decision-${d.id}`}>
                    <button
                      type="button"
                      className="decision-row"
                      aria-current={selected === d.id ? "true" : undefined}
                      onClick={() => setSelected(d.id)}
                    >
                      <span className={`state ${dest.tone}`} aria-hidden="true">
                        {dest.tone === "review" ? (
                          "?"
                        ) : dest.tone === "failed" ? (
                          "!"
                        ) : (
                          <Icon name="check" size={12} />
                        )}
                      </span>
                      <span className="from">{senderName(d.from)}</span>
                      <span className="subject">{d.subject}</span>
                      <span className={`dest ${dest.tone}`}>{dest.label}</span>
                      <span
                        className="conf"
                        role="img"
                        aria-label={`Confiance ${Math.round(confidence(d) * 100)} %`}
                      >
                        <span style={{ width: `${confidence(d) * 100}%` }} />
                      </span>
                      <time dateTime={d.createdAt}>{shortTime(d.createdAt)}</time>
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="kbd-help muted">
              <kbd>j</kbd> <kbd>k</kbd> naviguer · <kbd>/</kbd> rechercher · <kbd>⌘K</kbd> tout le reste
            </p>
          </section>
          {selected && <DecisionPanel key={selected} id={selected} onChanged={load} onToast={toast.show} />}
        </div>
      )}
      {toast.view}
    </div>
  );
}

function DecisionPanel({
  id,
  onChanged,
  onToast,
}: {
  id: number;
  onChanged: () => Promise<void>;
  onToast: (t: { text: string }) => void;
}) {
  const [d, setD] = useState<Detail | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [undone, setUndone] = useState(false);
  const reload = useCallback(async () => setD((await api<Detail>("GET", `/api/decisions/${id}`)).data), [id]);
  useEffect(() => {
    void reload();
  }, [reload]);
  const scores = useMemo(() => (d ? Object.entries(d.scores).sort((a, b) => b[1] - a[1]) : []), [d]);
  if (!d) return <aside className="decision-panel" aria-label="Détail de la décision" />;
  async function undo() {
    const r = await api<{ ok?: boolean; error?: string }>("POST", `/api/decisions/${id}/undo`);
    setConfirm(false);
    if (r.status === 200) {
      setUndone(true);
      onToast({ text: "Rangement annulé : l'email est revenu dans son dossier d'origine." });
    } else onToast({ text: `Échec de l'annulation : ${r.data.error}` });
    await reload();
    await onChanged();
  }
  const dest = destinationOf(d);
  return (
    <aside className="decision-panel" aria-label="Détail de la décision">
      <p className="muted small">
        {d.from} · {d.mailbox.name} · {formatDate(d.createdAt)}
      </p>
      <h2>{d.subject}</h2>
      <p className={`dest-line ${dest.tone}`}>
        {d.action?.kind === "move" ? (
          <>
            {d.status === "simulated" ? "Serait rangé dans" : "Rangé dans"}{" "}
            <strong>{d.retained[0]?.path}</strong>
            {d.destination && <span className="muted small"> · {d.destination}</span>}
          </>
        ) : (
          <strong>{dest.label}</strong>
        )}
      </p>

      {d.justification && (
        <>
          <h3>Pourquoi</h3>
          <p className="why">{d.justification}</p>
        </>
      )}
      {d.error && <p className="error">Erreur : {d.error}</p>}

      {scores.length > 0 && (
        <>
          <h3>Scores</h3>
          <ul className="scores">
            {scores.map(([cat, score]) => (
              <li key={cat}>
                <span className="name" title={d.categoryPaths[cat] ?? cat}>
                  {d.categoryPaths[cat] ?? cat}
                </span>
                <span className="bar">
                  <span style={{ width: `${score * 100}%` }} />
                </span>
                <span className="pct">{Math.round(score * 100)}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      <p className="muted small meta">
        Version {d.profileVersion} du Profil · {d.model ?? "—"} · {d.durationMs} ms ·{" "}
        {STATUS_LABELS[d.status] ?? d.status}
      </p>

      {d.status === "applied" && (
        <div className="row">
          {confirm ? (
            <>
              <button type="button" className="danger" onClick={undo}>
                Confirmer l'annulation
              </button>
              <button type="button" className="secondary" onClick={() => setConfirm(false)}>
                Garder
              </button>
            </>
          ) : (
            <button type="button" className="secondary" onClick={() => setConfirm(true)}>
              Annuler le rangement
            </button>
          )}
        </div>
      )}

      {(d.prompt.system || d.prompt.user) && (
        <details className="prompt-details">
          <summary>Ce qui a été envoyé au modèle</summary>
          {d.prompt.system && (
            <section aria-label="Prompt système">
              <h3>Prompt système</h3>
              <pre className="prompt">{d.prompt.system}</pre>
            </section>
          )}
          {d.prompt.user && (
            <section aria-label="Message envoyé">
              <h3>Message envoyé</h3>
              <pre className="prompt">{d.prompt.user}</pre>
            </section>
          )}
        </details>
      )}
      {/* Après une annulation, l'UI propose la correction dans le Banc d'essai. */}
      {undone || d.status === "undone" ? (
        <AddToDataset key={`${d.id}-${undone}`} decisionId={d.id} correction />
      ) : (
        <details className="prompt-details">
          <summary>Ajouter au Banc d'essai</summary>
          <AddToDataset decisionId={d.id} correction={false} />
        </details>
      )}
    </aside>
  );
}
