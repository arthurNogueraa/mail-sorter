import { count } from "@mail-sorter/core";
import {
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { api, apiForm, listOf } from "../api";
import { FilePicker } from "../file-picker";
import { type ActionView, describeAction } from "../format";
import { EmptyIllustration } from "../illustrations";
import { BusyButton, LoadingPanel, Skeleton, TaskProgress } from "../loading";
import { cancelTask, followTask, type TaskView } from "../tasks";
import { ComparisonPanel } from "./Comparison";

type Dataset = {
  id: number;
  name: string;
  profile: { id: number; name: string } | null;
  total: number;
  labeled: number;
  suggested: number;
  prelabel?: { running: boolean; total: number; done: number; failed: number; error: string | null } | null;
};
type Column = { id: string; name: string; path: string; group: string; depth: number };
type Row = {
  id: number;
  from: string;
  subject: string;
  date: string;
  labels: string[] | null;
  suggestion: { labels: string[] } | null;
  expectedAction: ActionView | null;
  pinnedIn: { id: number; name: string }[];
};
type Lite = { id: number; name: string };

/** Banc d'essai : Jeux de données et étiquetage en tableur. */
export function BenchScreen() {
  const [datasets, setDatasets] = useState<Dataset[] | null>(null);
  const [profiles, setProfiles] = useState<Lite[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const load = useCallback(
    async () => setDatasets(listOf<Dataset>((await api<Dataset[]>("GET", "/api/datasets")).data)),
    [],
  );
  useEffect(() => {
    void load();
    void api<Lite[]>("GET", "/api/profiles").then((r) => setProfiles(listOf<Lite>(r.data)));
  }, [load]);

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const r = await api<Dataset>("POST", "/api/datasets", {
      name: String(f.get("name")),
      profileId: f.get("profileId") ? Number(f.get("profileId")) : null,
    });
    if (r.status === 201) {
      await load();
      setOpen(r.data.id);
    }
  }

  if (open !== null) {
    return (
      <DatasetView
        id={open}
        profiles={profiles}
        onClose={() => {
          setOpen(null);
          void load();
        }}
      />
    );
  }
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Banc d'essai</h1>
          <p className="muted">
            Étiquetez des emails réels, puis mesurez quel Profil les range le mieux avant de l'activer.
          </p>
        </div>
      </header>
      <form className="inline-form" aria-label="Nouveau Jeu de données" onSubmit={create}>
        <label>
          Nom du Jeu de données
          <input name="name" required placeholder="ex. Décembre" />
        </label>
        <label>
          Profil de référence (ses Catégories forment les colonnes)
          <select name="profileId" required>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={profiles.length === 0}>
          Créer
        </button>
      </form>
      {datasets === null && <Skeleton rows={3} />}
      {datasets?.length === 0 && (
        <section className="empty-state">
          <EmptyIllustration kind="bench" />
          <h2>Aucun Jeu de données pour l'instant</h2>
          <p className="muted">
            Un Jeu de données, ce sont des emails que vous étiquetez vous-même : il sert à mesurer quel Profil
            les range le mieux, avant de l'activer. Créez-en un ci-dessus.
          </p>
        </section>
      )}
      {datasets && datasets.length > 0 && (
        <ul className="list-rows">
          {datasets.map((d) => (
            <li key={d.id}>
              <section aria-label={d.name} className="list-row">
                <div className="grow">
                  <h2>{d.name}</h2>
                  <p className="muted small">
                    {d.labeled} / {d.total} étiquetés
                    {d.suggested
                      ? ` · ${count(d.suggested, "suggestion à valider", "suggestions à valider")}`
                      : ""}{" "}
                    · Profil de référence : {d.profile?.name ?? "aucun"}
                  </p>
                </div>
                <progress
                  className="thin"
                  max={Math.max(d.total, 1)}
                  value={d.labeled}
                  aria-label={`Avancement de « ${d.name} »`}
                />
                <button type="button" className="secondary" onClick={() => setOpen(d.id)}>
                  Ouvrir
                </button>
              </section>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function DatasetView({ id, profiles, onClose }: { id: number; profiles: Lite[]; onClose: () => void }) {
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [columns, setColumns] = useState<Column[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [message, setMessage] = useState("");
  const [pinProfile, setPinProfile] = useState<number | null>(null);
  const [tab, setTab] = useState<"label" | "import" | "compare" | null>(null);
  const rowRefs = useRef<(HTMLTableRowElement | null)[]>([]);
  const load = useCallback(async () => {
    const [d, s] = await Promise.all([
      api<Dataset>("GET", `/api/datasets/${id}`),
      api<{ columns: Column[]; rows: Row[] }>("GET", `/api/datasets/${id}/rows`),
    ]);
    setDataset(d.data);
    setColumns(s.data.columns);
    setRows(s.data.rows);
    setPinProfile((p) => p ?? d.data.profile?.id ?? null);
    // Premier affichage : un Jeu vide commence par l'import, sinon par l'étiquetage.
    setTab((t) => t ?? (s.data.rows.length === 0 ? "import" : "label"));
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);
  // Suivi du pré-étiquetage en cours.
  const running = dataset?.prelabel?.running;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => void load(), 2000);
    return () => clearInterval(t);
  }, [running, load]);

  const replace = (row: Row) => setRows((all) => all.map((r) => (r.id === row.id ? row : r)));
  async function setLabels(row: Row, labels: string[] | null) {
    const r = await api<Row>("PUT", `/api/datasets/${id}/emails/${row.id}`, { labels });
    if (r.status === 200) replace(r.data);
  }
  function toggle(row: Row, catId: string) {
    const current = new Set(row.labels ?? []);
    if (current.has(catId)) current.delete(catId);
    else current.add(catId);
    void setLabels(row, [...current]);
  }
  async function accept(row: Row) {
    const r = await api<Row>("POST", `/api/datasets/${id}/emails/${row.id}/accept`);
    if (r.status === 200) replace(r.data);
  }
  async function pin(row: Row, on: boolean) {
    if (!pinProfile) return;
    const r = on
      ? await api<{ error?: string }>("POST", `/api/profiles/${pinProfile}/pins`, { datasetEmailId: row.id })
      : await api<{ error?: string }>("DELETE", `/api/profiles/${pinProfile}/pins/${row.id}`);
    setMessage(
      r.status === 200
        ? on
          ? "Exemple épinglé : nouvelle Version du Profil."
          : "Exemple retiré : nouvelle Version du Profil."
        : (r.data.error ?? "Échec."),
    );
    await load();
  }
  async function remove(row: Row) {
    await api("DELETE", `/api/datasets/${id}/emails/${row.id}`);
    setRows((all) => all.filter((r) => r.id !== row.id));
  }
  async function prelabel(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const r = await api<Dataset & { error?: string }>("POST", `/api/datasets/${id}/prelabel`, {
      profileId: Number(f.get("profileId")),
    });
    if (r.status === 202) setDataset(r.data);
    else setMessage(r.data.error ?? "Pré-étiquetage impossible.");
  }

  /** Raccourcis : ↑/↓ changent de ligne, 1–9 cochent la n-ième Catégorie, 0 = aucune, Entrée valide la suggestion, Suppr efface. */
  function onKey(e: KeyboardEvent<HTMLTableRowElement>, index: number) {
    const row = rows[index];
    if (!row) return;
    const focus = (i: number) => rowRefs.current[Math.max(0, Math.min(rows.length - 1, i))]?.focus();
    if (e.key === "ArrowDown") focus(index + 1);
    else if (e.key === "ArrowUp") focus(index - 1);
    else if (/^[1-9]$/.test(e.key)) {
      const col = columns[Number(e.key) - 1];
      if (col) toggle(row, col.id);
    } else if (e.key === "0") void setLabels(row, []);
    else if (e.key === "Enter" && row.suggestion) void accept(row);
    else if (e.key === "Delete" || e.key === "Backspace") void setLabels(row, null);
    else return;
    e.preventDefault();
  }

  if (!dataset) return <LoadingPanel />;
  const groups: { name: string; span: number }[] = [];
  for (const c of columns) {
    const last = groups[groups.length - 1];
    if (last && last.name === c.group) last.span++;
    else groups.push({ name: c.group, span: 1 });
  }
  const progress = dataset.total ? Math.round((dataset.labeled / dataset.total) * 100) : 0;
  const TABS = [
    { id: "label", label: `Étiquetage (${dataset.total})` },
    { id: "import", label: "Ajouter des emails" },
    { id: "compare", label: "Comparer" },
  ] as const;
  return (
    <div className="dataset">
      <header className="page-head">
        <div>
          <p className="crumb">
            <button type="button" className="link" onClick={onClose}>
              Banc d'essai
            </button>{" "}
            /
          </p>
          <h1>{dataset.name}</h1>
          <p className="muted">
            {dataset.labeled} / {dataset.total} étiquetés · Profil de référence :{" "}
            {dataset.profile?.name ?? "aucun"}
          </p>
          <progress className="thin" max={100} value={progress} aria-label="Avancement de l'étiquetage" />
        </div>
        <button type="button" className="secondary" onClick={onClose}>
          Fermer
        </button>
      </header>
      <fieldset className="segmented tabs">
        <legend className="sr-only">Vue du Jeu de données</legend>
        {TABS.map((t) => (
          <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </fieldset>
      {message && <p role="status">{message}</p>}
      {tab === "import" && (
        <ImportPanel
          datasetId={id}
          onImported={(text) => {
            setMessage(text);
            setTab("label");
            void load();
          }}
        />
      )}
      {tab === "compare" && <ComparisonPanel datasetId={id} profiles={profiles} />}
      {tab === "label" && rows.length === 0 && (
        <section className="empty-state">
          <EmptyIllustration kind="bench" />
          <h2>Aucun email dans ce Jeu</h2>
          <p className="muted">
            Importez des emails (fichiers, Boîte ou recherche), puis étiquetez-les au clavier.
          </p>
          <button type="button" onClick={() => setTab("import")}>
            Importer des emails
          </button>
        </section>
      )}
      {tab === "label" && rows.length > 0 && (
        <>
          <div className="sheet-toolbar">
            <form className="row" aria-label="Pré-étiquetage" onSubmit={prelabel}>
              <label className="inline">
                Pré-étiqueter avec
                <select name="profileId" defaultValue={dataset.profile?.id}>
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" className="secondary small" disabled={Boolean(running)}>
                Lancer le pré-étiquetage
              </button>
              {dataset.prelabel && (
                <span className="muted small" role="status" aria-label="Progression du pré-étiquetage">
                  {dataset.prelabel.running ? "En cours" : "Terminé"} : {dataset.prelabel.done} /{" "}
                  {dataset.prelabel.total}
                  {dataset.prelabel.failed ? ` · ${dataset.prelabel.failed} en échec` : ""}
                </span>
              )}
            </form>
            <label className="inline">
              Épingler dans le Profil
              <select
                value={pinProfile ?? ""}
                onChange={(e: ChangeEvent<HTMLSelectElement>) => setPinProfile(Number(e.target.value))}
              >
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="kbd-help muted">
            Ligne choisie : <kbd>↑</kbd> <kbd>↓</kbd> changer de ligne · <kbd>1</kbd>–<kbd>9</kbd> cocher une
            Catégorie · <kbd>0</kbd> aucune Catégorie · <kbd>↵</kbd> valider la suggestion · <kbd>Suppr</kbd>{" "}
            effacer
          </p>
          <div className="sheet">
            <table aria-label="Étiquetage">
              <thead>
                <tr>
                  <th colSpan={2} />
                  {groups.map((g) => (
                    <th key={g.name} colSpan={g.span} className="group">
                      {g.name}
                    </th>
                  ))}
                  <th colSpan={2} />
                </tr>
                <tr>
                  <th>Email</th>
                  <th>Date</th>
                  {columns.map((c, i) => (
                    <th key={c.id} title={c.path} className={c.depth ? "child" : ""}>
                      {i < 9 ? <kbd>{i + 1}</kbd> : null} {c.name}
                    </th>
                  ))}
                  <th>Action attendue</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr
                    key={row.id}
                    ref={(el) => {
                      rowRefs.current[i] = el;
                    }}
                    tabIndex={0}
                    aria-label={row.subject}
                    onKeyDown={(e) => onKey(e, i)}
                    className={row.labels === null ? "unlabeled" : ""}
                  >
                    <td>
                      <strong>{row.subject || "(sans sujet)"}</strong>
                      <br />
                      <span className="muted small">{row.from}</span>
                    </td>
                    <td className="small">
                      {row.date ? new Date(row.date).toLocaleDateString("fr-FR") : ""}
                    </td>
                    {columns.map((c) => {
                      const suggested = row.labels === null && Boolean(row.suggestion?.labels.includes(c.id));
                      return (
                        <td key={c.id} className={suggested ? "suggested" : ""}>
                          <input
                            type="checkbox"
                            tabIndex={-1}
                            aria-label={`${c.path} pour « ${row.subject} »${suggested ? " (suggéré)" : ""}`}
                            checked={Boolean(row.labels?.includes(c.id))}
                            onChange={() => toggle(row, c.id)}
                          />
                          {suggested && <span aria-hidden="true">◌</span>}
                        </td>
                      );
                    })}
                    <td className="small" aria-label={`Action attendue pour « ${row.subject} »`}>
                      {row.expectedAction ? (
                        describeAction(row.expectedAction)
                      ) : (
                        <span className="muted">à étiqueter</span>
                      )}
                    </td>
                    <td className="row">
                      {row.labels === null && row.suggestion && (
                        <button type="button" className="small" tabIndex={-1} onClick={() => accept(row)}>
                          Valider la suggestion
                        </button>
                      )}
                      {row.labels !== null && pinProfile && (
                        <button
                          type="button"
                          className="secondary small"
                          tabIndex={-1}
                          onClick={() => pin(row, !row.pinnedIn.some((p) => p.id === pinProfile))}
                        >
                          {row.pinnedIn.some((p) => p.id === pinProfile) ? "Désépingler" : "Épingler"}
                        </button>
                      )}
                      <button
                        type="button"
                        className="secondary small"
                        tabIndex={-1}
                        aria-label={`Retirer « ${row.subject} »`}
                        onClick={() => remove(row)}
                      >
                        Retirer
                      </button>
                    </td>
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

function ImportPanel({
  datasetId,
  onImported,
}: {
  datasetId: number;
  onImported: (message: string) => void;
}) {
  const [tab, setTab] = useState<"files" | "mailbox" | "search">("files");
  const [mailboxes, setMailboxes] = useState<Lite[]>([]);
  const [busy, setBusy] = useState(false);
  const [task, setTask] = useState<TaskView | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    void api<Lite[]>("GET", "/api/mailboxes").then((r) => setMailboxes(listOf<Lite>(r.data)));
  }, []);
  const report = (r: { added: number; duplicates: number; missing?: number; failed?: number }) =>
    `${count(r.added, "email ajouté", "emails ajoutés")}${r.duplicates ? `, ${count(r.duplicates, "déjà présent", "déjà présents")}` : ""}${r.failed ? `, ${count(r.failed, "illisible", "illisibles")}` : ""}${r.missing ? `, ${count(r.missing, "introuvable", "introuvables")}` : ""}.`;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setBusy(true);
    setError("");
    setTask(null);
    type Imported = { added: number; duplicates: number; error?: string };
    let start: { status: number; data: unknown };
    if (tab === "files") {
      start = await apiForm(`/api/datasets/${datasetId}/import/files`, f);
    } else {
      const num = (k: string) => (f.get(k) ? Number(f.get(k)) : undefined);
      const str = (k: string) => (f.get(k) ? String(f.get(k)) : undefined);
      start = await api("POST", `/api/datasets/${datasetId}/import/${tab}`, {
        mailboxId: num("mailboxId"),
        folder: str("folder") ?? "INBOX",
        ...(tab === "mailbox"
          ? {
              since: str("since"),
              before: str("before"),
              perSenderCap: num("perSenderCap"),
              limit: num("limit") ?? 200,
            }
          : { query: str("query") }),
      });
    }
    // Import en tâche de fond : l'écran reste utilisable, la progression s'affiche.
    const { status, data, task: last } = await followTask<Imported>(start, setTask);
    setBusy(false);
    setTask(null);
    if (status !== 200) return setError(data.error ?? "Import impossible.");
    if (last?.status === "cancelled") return onImported(`Import arrêté : ${report(data)}`);
    form.reset();
    onImported(report(data));
  }
  return (
    <section className="card wide" aria-label="Importer des emails">
      <h2>Importer des emails</h2>
      <div className="row" role="tablist">
        {(
          [
            ["files", "Fichiers .eml / .mbox"],
            ["mailbox", "Depuis une Boîte"],
            ["search", "Recherche dans une Boîte"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? "small" : "secondary small"}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>
      <form onSubmit={submit} className="row">
        {tab === "files" ? (
          <FilePicker label="Fichiers" name="files" multiple accept=".eml,.mbox,message/rfc822" required />
        ) : (
          <>
            <label>
              Boîte
              <select name="mailboxId" required>
                {mailboxes.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Dossier
              <input name="folder" defaultValue="INBOX" required />
            </label>
            {tab === "mailbox" ? (
              <>
                <label>
                  Depuis le
                  <input name="since" type="date" />
                </label>
                <label>
                  Avant le
                  <input name="before" type="date" />
                </label>
                <label>
                  Plafond par expéditeur
                  <input name="perSenderCap" type="number" min={1} placeholder="aucun" />
                </label>
                <label>
                  Nombre maximal
                  <input name="limit" type="number" min={1} max={2000} defaultValue={200} />
                </label>
              </>
            ) : (
              <label>
                Sujet ou expéditeur contient
                <input name="query" minLength={2} required />
              </label>
            )}
          </>
        )}
        {busy ? (
          <TaskProgress
            task={task}
            label="Import en cours"
            onCancel={task ? () => void cancelTask(task.id) : undefined}
          />
        ) : (
          <BusyButton type="submit" busy={false}>
            Importer
          </BusyButton>
        )}
      </form>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

/** Ajout d'une décision du journal à un Jeu de données ; après une Annulation, avec les bonnes Catégories. */
export function AddToDataset({ decisionId, correction }: { decisionId: number; correction: boolean }) {
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [datasetId, setDatasetId] = useState<number | null>(null);
  const [columns, setColumns] = useState<Column[]>([]);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState("");
  useEffect(() => {
    void api<Dataset[]>("GET", "/api/datasets").then((r) => {
      const data = listOf<Dataset>(r.data);
      setDatasets(data);
      setDatasetId(data[0]?.id ?? null);
    });
  }, []);
  useEffect(() => {
    if (datasetId === null || !correction) return;
    void api<Column[]>("GET", `/api/datasets/${datasetId}/columns`).then((r) =>
      setColumns(listOf<Column>(r.data)),
    );
  }, [datasetId, correction]);
  if (datasets.length === 0)
    return (
      <p className="muted small">Créez un Jeu de données dans le Banc d'essai pour y ajouter cet email.</p>
    );

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const r = await api<{ added: number; duplicates: number; missing: number; error?: string }>(
      "POST",
      `/api/datasets/${datasetId}/import/decisions`,
      { items: [{ decisionId, ...(correction ? { labels: [...chosen] } : {}) }] },
    );
    setMessage(
      r.status !== 200
        ? (r.data.error ?? "Ajout impossible.")
        : r.data.added
          ? "Ajouté au Jeu de données."
          : r.data.duplicates
            ? "Déjà dans ce Jeu de données."
            : "Email introuvable sur le serveur.",
    );
  }
  return (
    <form aria-label="Ajouter au Jeu de données" onSubmit={add}>
      <h3>
        {correction
          ? "Corriger : ajouter au Banc d'essai avec les bonnes Catégories"
          : "Ajouter au Banc d'essai"}
      </h3>
      <label>
        Jeu de données
        <select value={datasetId ?? ""} onChange={(e) => setDatasetId(Number(e.target.value))}>
          {datasets.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </label>
      {correction && (
        <fieldset>
          <legend>Bonnes Catégories</legend>
          {columns.map((c) => (
            <label key={c.id} className="check">
              <input
                type="checkbox"
                checked={chosen.has(c.id)}
                onChange={(ev) => {
                  const next = new Set(chosen);
                  if (ev.target.checked) next.add(c.id);
                  else next.delete(c.id);
                  setChosen(next);
                }}
              />
              {c.path}
            </label>
          ))}
        </fieldset>
      )}
      <button type="submit" className="secondary">
        Ajouter au Jeu de données
      </button>
      {message && <p role="status">{message}</p>}
    </form>
  );
}
