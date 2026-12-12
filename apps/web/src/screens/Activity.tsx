// Activité : l'accueil. Liste dense des emails triés, filtres (Tout, À vérifier, Rangés, Laissés en vue, En
// échec), panneau « Pourquoi » avec la justification et les scores, navigation au clavier (j/k, /, u).
// Remplace l'ancien Tableau de bord et l'ancien Journal.
import { count } from "@mail-sorter/core";
import { type FormEvent, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api, listOf } from "../api";
import { type ActionView, formatDate, STATUS_LABELS } from "../format";
import { Icon } from "../icons";
import { EmptyIllustration } from "../illustrations";
import { Skeleton } from "../loading";
import { notifyDataChanged, ScreenCommands } from "../shell";
import { SORT_MODE_LABELS, type SortMode } from "../sort-modes";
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
  correctedAt: string | null;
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
    mode: SortMode;
    nextRunAt: string | null;
    alerts: string[];
  }[];
  today: { sorted: number; keptInPlace: number; simulated: number; failed: number };
  /** Propositions en attente de validation. */
  pending?: number;
};

type View = "all" | "pending" | "review" | "sorted" | "kept" | "failed";
const VIEWS: { id: View; label: string }[] = [
  { id: "all", label: "Tout" },
  { id: "pending", label: "À valider" },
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
  tone: "move" | "stay" | "review" | "failed" | "undone" | "pending";
} {
  if (d.status === "failed") return { label: "En échec", tone: "failed" };
  if (d.status === "proposed")
    return { label: `→ ${d.retained[0]?.path.split(" > ").at(-1) ?? "?"}`, tone: "pending" };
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
  const [detail, setDetail] = useState<Detail | null>(null);
  const [busy, setBusy] = useState(false);
  const setCommands = useContext(ScreenCommands);

  const load = useCallback(async () => {
    const params = new URLSearchParams(viewQuery(view));
    if (q.trim()) params.set("q", q.trim());
    if (mailboxId) params.set("mailboxId", mailboxId);
    const data = listOf<Decision>((await api<Decision[]>("GET", `/api/decisions?${params}`)).data);
    setRows(data);
    setSelected((s) => (s && data.some((d) => d.id === s) ? s : (data[0]?.id ?? null)));
  }, [view, q, mailboxId]);
  useEffect(() => {
    void load();
  }, [load]);
  const refreshSummary = useCallback(async () => {
    const r = await api<Dashboard>("GET", "/api/dashboard");
    if (r.status === 200) setDash(r.data);
  }, []);
  useEffect(() => {
    const summary = () => {
      void refreshSummary();
      void api<Costs>("GET", "/api/costs").then((r) => setCosts(r.data));
    };
    summary();
    // Le tri tourne en arrière-plan : la liste et le résumé se rafraîchissent régulièrement.
    const t = setInterval(() => {
      summary();
      void load();
    }, 30_000);
    return () => clearInterval(t);
  }, [load, refreshSummary]);

  const reloadDetail = useCallback(async () => {
    if (!selected) return setDetail(null);
    const r = await api<Detail>("GET", `/api/decisions/${selected}`);
    setDetail(r.status === 200 ? r.data : null);
  }, [selected]);
  useEffect(() => {
    setDetail(null);
    void reloadDetail();
  }, [reloadDetail]);

  /** Catégories du Profil, dans l'ordre de l'arbre : les 9 premières répondent aux touches 1 à 9. */
  const categories = useMemo(
    () => (detail ? Object.entries(detail.categoryPaths).map(([id, path]) => ({ id, path })) : []),
    [detail],
  );

  /** « Ranger ailleurs » : déplace l'email, mémorise la correction ; « Annuler » rétablit tout. */
  const correct = useCallback(
    async (categoryId: string | null) => {
      if (!detail || busy) return;
      const id = detail.id;
      setBusy(true);
      const r = await api<{ error?: string }>("POST", `/api/decisions/${id}/correct`, { categoryId });
      setBusy(false);
      await Promise.all([load(), reloadDetail()]);
      notifyDataChanged();
      if (r.status !== 200) return toast.show({ text: `Impossible de ranger : ${r.data.error}` });
      const name = categoryId ? (detail.categoryPaths[categoryId] ?? categoryId) : "la boîte de réception";
      toast.show({
        text: `Rangé dans ${name}. Krino s'en souviendra pour les prochains tris.`,
        action: {
          label: "Annuler",
          run: () =>
            void api<{ error?: string }>("POST", `/api/decisions/${id}/correct/undo`).then(async (u) => {
              await Promise.all([load(), reloadDetail()]);
              toast.show({
                text: u.status === 200 ? "Correction annulée." : `Annulation impossible : ${u.data.error}`,
              });
            }),
        },
      });
    },
    [detail, busy, load, reloadDetail, toast],
  );
  /** Accepter ou refuser des Propositions (mode Avec validation), une ou toutes celles de la vue. */
  const decide = useCallback(
    async (verdict: "accept" | "reject", ids: number[]) => {
      if (ids.length === 0 || busy) return;
      setBusy(true);
      const r = await api<{
        applied?: number;
        movedByUser?: number;
        rejected?: number;
        failed?: number;
        stale?: number;
        error?: string;
      }>("POST", `/api/proposals/${verdict}`, { ids });
      setBusy(false);
      await Promise.all([load(), reloadDetail(), refreshSummary()]);
      notifyDataChanged();
      if (r.status !== 200) return toast.show({ text: `Impossible : ${r.data.error}` });
      const x = r.data;
      toast.show({
        text:
          verdict === "accept"
            ? `${count(x.applied ?? 0, "email rangé", "emails rangés")}${x.movedByUser ? `, ${count(x.movedByUser, "déjà déplacé", "déjà déplacés")} entre-temps (rien n'a été fait)` : ""}${x.failed ? `, ${x.failed} en échec` : ""}.`
            : `${count(x.rejected ?? 0, "proposition refusée", "propositions refusées")} : ${(x.rejected ?? 0) > 1 ? "les emails restent" : "l'email reste"} dans la boîte, et mail-sorter s'en souviendra.`,
      });
    },
    [busy, load, reloadDetail, refreshSummary, toast],
  );
  const suggestion = detail ? Object.entries(detail.scores).sort((a, b) => b[1] - a[1])[0]?.[0] : undefined;

  // Palette ⌘K : « Ranger dans … » pour l'email choisi.
  useEffect(() => {
    setCommands(
      detail
        ? [
            ...categories.map((c) => ({
              id: `correct-${c.id}`,
              label: `Ranger dans ${c.path}`,
              hint: "Email choisi",
              run: () => void correct(c.id),
            })),
            {
              id: "correct-stay",
              label: "Laisser dans la boîte de réception",
              hint: "Email choisi",
              run: () => void correct(null),
            },
          ]
        : [],
    );
    return () => setCommands([]);
  }, [detail, categories, correct, setCommands]);

  // Clavier : j/↓ et k/↑ pour naviguer, / pour chercher, 1 à 9 pour ranger, 0 pour laisser en place,
  // Entrée pour accepter la suggestion d'un email à vérifier, a/r pour valider ou refuser une Proposition.
  // Ignoré pendant la saisie.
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
      } else if (/^[1-9]$/.test(e.key) && categories[Number(e.key) - 1]) {
        e.preventDefault();
        void correct(categories[Number(e.key) - 1]?.id ?? null);
      } else if (e.key === "0") {
        e.preventDefault();
        void correct(null);
      } else if ((e.key === "a" || e.key === "r") && detail?.status === "proposed") {
        e.preventDefault();
        void decide(e.key === "a" ? "accept" : "reject", [detail.id]);
      } else if (
        e.key === "Enter" &&
        // Sur un bouton ou un lien, Entrée garde son rôle (sauf sur une ligne de la liste).
        (!t.closest("button, a") || t.closest(".decision-row")) &&
        detail &&
        destinationOf(detail).tone === "review" &&
        suggestion
      ) {
        e.preventDefault();
        void correct(suggestion);
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [rows, selected, categories, correct, decide, detail, suggestion]);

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
                <span>{SORT_MODE_LABELS[m.mode]}</span>
                <span>Profil : {m.profile?.name ?? "aucun"}</span>
                {m.alerts.map((a) => (
                  <span key={a} className="alert-text">
                    {a.replace(/\.$/, "")}
                  </span>
                ))}
              </li>
            ))}
          </ul>
        )}
      </header>

      {dash && mailboxes.length === 0 ? (
        <section className="empty-state">
          <EmptyIllustration kind="activity" />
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
                    {v.id === "pending" && (dash?.pending ?? 0) > 0 && (
                      <span className="count-badge">{dash?.pending}</span>
                    )}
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
            {view === "pending" && rows && rows.length > 0 && (
              <fieldset className="bulk-bar" aria-label="Valider en lot">
                <span className="muted small">
                  {count(rows.length, "déplacement attend", "déplacements attendent")} votre accord
                </span>
                <button
                  type="button"
                  className="small"
                  disabled={busy}
                  onClick={() =>
                    void decide(
                      "accept",
                      rows.map((d) => d.id),
                    )
                  }
                >
                  Tout accepter
                </button>
                <button
                  type="button"
                  className="secondary small"
                  disabled={busy}
                  onClick={() =>
                    void decide(
                      "reject",
                      rows.map((d) => d.id),
                    )
                  }
                >
                  Tout refuser
                </button>
              </fieldset>
            )}
            {rows === null && <Skeleton rows={6} />}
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
                        {dest.tone === "review" || dest.tone === "pending" ? (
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
                        className={`conf ${dest.tone === "review" ? "low" : ""}`}
                        aria-label={`Confiance ${Math.round(confidence(d) * 100)} %`}
                        title="Score de la Catégorie la plus probable"
                      >
                        {d.status === "failed" ? "—" : `${Math.round(confidence(d) * 100)} %`}
                      </span>
                      <time dateTime={d.createdAt}>{shortTime(d.createdAt)}</time>
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="kbd-help muted">
              <kbd>j</kbd> <kbd>k</kbd> naviguer · <kbd>1</kbd>–<kbd>9</kbd> ranger · <kbd>0</kbd> laisser en
              place · <kbd>↵</kbd> accepter la suggestion ·{" "}
              {view === "pending" && (
                <>
                  <kbd>a</kbd> valider · <kbd>r</kbd> refuser ·{" "}
                </>
              )}
              <kbd>/</kbd> rechercher · <kbd>⌘K</kbd> tout
            </p>
          </section>
          {selected && (
            <DecisionPanel
              key={selected}
              d={detail}
              categories={categories}
              suggestion={suggestion}
              busy={busy}
              onCorrect={correct}
              onDecide={(verdict) => detail && void decide(verdict, [detail.id])}
              onReload={reloadDetail}
              onChanged={load}
              onToast={toast.show}
            />
          )}
        </div>
      )}
      {toast.view}
    </div>
  );
}

/** Scores affichés d'emblée dans le détail ; les suivants sont repliés. */
const SCORES_SHOWN = 4;

function ScoreList({ scores, paths }: { scores: [string, number][]; paths: Record<string, string> }) {
  return (
    <ul className="scores">
      {scores.map(([cat, score]) => (
        <li key={cat}>
          <span className="name" title={paths[cat] ?? cat}>
            {paths[cat] ?? cat}
          </span>
          <span className="bar">
            <span style={{ width: `${score * 100}%` }} />
          </span>
          <span className="pct">{Math.round(score * 100)}</span>
        </li>
      ))}
    </ul>
  );
}

function DecisionPanel({
  d,
  categories,
  suggestion,
  busy,
  onCorrect,
  onDecide,
  onReload,
  onChanged,
  onToast,
}: {
  d: Detail | null;
  categories: { id: string; path: string }[];
  suggestion: string | undefined;
  busy: boolean;
  onCorrect: (categoryId: string | null) => Promise<void>;
  onDecide: (verdict: "accept" | "reject") => void;
  onReload: () => Promise<void>;
  onChanged: () => Promise<void>;
  onToast: (t: { text: string }) => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [undone, setUndone] = useState(false);
  const scores = useMemo(() => (d ? Object.entries(d.scores).sort((a, b) => b[1] - a[1]) : []), [d]);
  if (!d) return <aside className="decision-panel" aria-label="Détail de la décision" />;
  async function undo() {
    if (!d) return;
    const r = await api<{ ok?: boolean; error?: string }>("POST", `/api/decisions/${d.id}/undo`);
    setConfirm(false);
    if (r.status === 200) {
      setUndone(true);
      onToast({ text: "Rangement annulé : l'email est revenu dans son dossier d'origine." });
    } else onToast({ text: `Échec de l'annulation : ${r.data.error}` });
    await onReload();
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
            {d.status === "simulated"
              ? "Serait rangé dans"
              : d.status === "proposed"
                ? "Propose de ranger dans"
                : "Rangé dans"}{" "}
            <strong>{d.retained[0]?.path}</strong>
            {d.destination && <span className="muted small"> · {d.destination}</span>}
          </>
        ) : (
          <strong>{dest.label}</strong>
        )}
      </p>

      {d.status === "applied" && (
        <div className="row panel-undo">
          {confirm ? (
            <>
              <button type="button" className="danger small" onClick={undo}>
                Confirmer l'annulation
              </button>
              <button type="button" className="secondary small" onClick={() => setConfirm(false)}>
                Garder
              </button>
            </>
          ) : (
            <button type="button" className="secondary small" onClick={() => setConfirm(true)}>
              Annuler le rangement
            </button>
          )}
        </div>
      )}

      {d.correctedAt && <p className="tag ok corrected">Corrigé par vous</p>}

      {d.status === "proposed" && (
        <section className="proposal-actions" aria-label="Valider la proposition">
          <button type="button" disabled={busy} onClick={() => onDecide("accept")}>
            <kbd>A</kbd>
            Accepter
          </button>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            title="L'email reste dans la boîte, et Krino s'en souviendra"
            onClick={() => onDecide("reject")}
          >
            <kbd>R</kbd>
            Refuser
          </button>
        </section>
      )}

      {d.status !== "undone" && d.status !== "moved_by_user" && categories.length > 0 && (
        <section className="move-to" aria-label="Ranger ailleurs">
          <h3>{dest.tone === "review" ? "Où le ranger ?" : "Pas au bon endroit ?"}</h3>
          <div className="move-buttons">
            {categories.map((c, i) => {
              const current = d.retained[0]?.id === c.id && d.action?.kind === "move";
              return (
                <button
                  key={c.id}
                  type="button"
                  className={c.id === suggestion && dest.tone === "review" ? "" : "secondary"}
                  aria-pressed={current}
                  disabled={busy || current}
                  title={c.path}
                  onClick={() => void onCorrect(c.id)}
                >
                  {i < 9 && <kbd>{i + 1}</kbd>}
                  {c.path.split(" > ").at(-1)}
                </button>
              );
            })}
            <button
              type="button"
              className="secondary"
              disabled={busy || (d.action?.kind === "stay" && dest.tone !== "review")}
              onClick={() => void onCorrect(null)}
            >
              <kbd>0</kbd>
              Laisser dans la boîte
            </button>
          </div>
        </section>
      )}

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
          <ScoreList scores={scores.slice(0, SCORES_SHOWN)} paths={d.categoryPaths} />
          {scores.length > SCORES_SHOWN && (
            <details className="more-scores">
              <summary>{count(scores.length - SCORES_SHOWN, "autre Catégorie", "autres Catégories")}</summary>
              <ScoreList scores={scores.slice(SCORES_SHOWN)} paths={d.categoryPaths} />
            </details>
          )}
        </>
      )}

      <p className="muted small meta">
        Version {d.profileVersion} du Profil · {d.model ?? "—"} · {d.durationMs} ms ·{" "}
        {STATUS_LABELS[d.status] ?? d.status}
      </p>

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
