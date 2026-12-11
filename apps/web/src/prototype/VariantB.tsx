// PROTOTYPE · Variante B « Console » : sombre, dense, tout au clavier. Dossiers à gauche, liste compacte,
// panneau « Pourquoi » à droite avec les scores. j/k ou ↑↓ pour naviguer, 1 à 7 pour ranger, Entrée pour valider.
import { useEffect, useMemo, useState } from "react";
import { FOLDERS, folderOf, STATS } from "./data";
import { Icon, useMails } from "./shared";

type Filter = "tout" | "à vérifier" | "rangé" | "laissé";

export function VariantB() {
  const { mails, move, approve, toast } = useMails();
  const [filter, setFilter] = useState<Filter>("tout");
  const [folder, setFolder] = useState<string | null>(null);
  const [sel, setSel] = useState(0);
  const [palette, setPalette] = useState(false);
  const list = useMemo(
    () => mails.filter((m) => (filter === "tout" || m.status === filter) && (!folder || m.folder === folder)),
    [mails, filter, folder],
  );
  const current = list[Math.min(sel, list.length - 1)];

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setPalette((p) => !p);
        return;
      }
      if (palette || (e.target as HTMLElement).closest("input")) return;
      if (e.key === "j" || e.key === "ArrowDown") setSel((s) => Math.min(s + 1, list.length - 1));
      if (e.key === "k" || e.key === "ArrowUp") setSel((s) => Math.max(s - 1, 0));
      const n = Number(e.key);
      if (current && n >= 1 && n <= FOLDERS.length) move(current.id, FOLDERS[n - 1].id);
      if (current && e.key === "Enter") approve(current.id);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [list.length, current, move, approve, palette]);

  const counts = (f: Filter) => mails.filter((m) => f === "tout" || m.status === f).length;

  return (
    <div className="pb">
      <aside className="pb-side">
        <div className="pb-brand">
          <span className="pb-logo">ms</span> mail-sorter
        </div>
        <button type="button" className="pb-search" onClick={() => setPalette(true)}>
          <Icon name="search" size={14} /> Rechercher, ranger… <kbd>⌘K</kbd>
        </button>
        <nav aria-label="Navigation principale">
          <a href="#/" aria-current="page">
            <Icon name="pulse" size={15} /> Activité
          </a>
          <a href="#/">
            <Icon name="sort" size={15} /> Règles de tri
          </a>
          <a href="#/">
            <Icon name="inbox" size={15} /> Boîtes
          </a>
          <a href="#/">
            <Icon name="gear" size={15} /> Réglages
          </a>
        </nav>
        <h3>Dossiers</h3>
        <ul className="pb-folders">
          {FOLDERS.map((f, i) => (
            <li key={f.id}>
              <button
                type="button"
                aria-pressed={folder === f.id}
                onClick={() => {
                  setFolder(folder === f.id ? null : f.id);
                  setSel(0);
                }}
              >
                <span className="pb-fdot" style={{ background: f.color }} />
                <span className="pb-fname">{f.name}</span>
                <span className="pb-count">{f.count}</span>
                <kbd>{i + 1}</kbd>
              </button>
            </li>
          ))}
        </ul>
        <div className="pb-status">
          <span className="pb-live" /> Prochain passage dans 2 min
          <small>
            {STATS.today} rangés aujourd'hui · {STATS.costMonth.toFixed(2).replace(".", ",")} € ce mois-ci
          </small>
        </div>
      </aside>

      <section className="pb-list" aria-label="Emails triés">
        <header>
          {(["tout", "à vérifier", "rangé", "laissé"] as Filter[]).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => {
                setFilter(f);
                setSel(0);
              }}
            >
              {f === "tout"
                ? "Tout"
                : f === "à vérifier"
                  ? "À vérifier"
                  : f === "rangé"
                    ? "Rangés"
                    : "Laissés en vue"}
              <span>{counts(f)}</span>
            </button>
          ))}
        </header>
        <ul>
          {list.map((m, i) => (
            <li key={m.id}>
              <button
                type="button"
                className="pb-row"
                aria-current={current?.id === m.id ? "true" : undefined}
                onClick={() => setSel(i)}
              >
                <span className={`pb-state ${m.status === "à vérifier" ? "warn" : ""}`} title={m.status}>
                  {m.status === "à vérifier" ? "?" : <Icon name="check" size={12} />}
                </span>
                <span className="pb-from">{m.from}</span>
                <span className="pb-subj">
                  {m.subject} <em>{m.snippet}</em>
                </span>
                <span className="pb-tag">
                  <span className="pb-fdot" style={{ background: folderOf(m.folder).color }} />
                  {folderOf(m.folder).name}
                </span>
                <span className="pb-conf" title={`Confiance ${Math.round(m.confidence * 100)} %`}>
                  <span style={{ width: `${m.confidence * 100}%` }} />
                </span>
                <time>{m.time}</time>
              </button>
            </li>
          ))}
        </ul>
        <footer>
          <kbd>j</kbd>
          <kbd>k</kbd> naviguer · <kbd>1</kbd>–<kbd>7</kbd> ranger · <kbd>↵</kbd> valider · <kbd>⌘K</kbd> tout
        </footer>
      </section>

      <aside className="pb-detail" aria-label="Détail">
        {current && (
          <>
            <p className="pb-meta">
              {current.from} · {current.email}
            </p>
            <h2>{current.subject}</h2>
            <p className="pb-snippet">{current.snippet}</p>
            <h3>Pourquoi ce dossier</h3>
            <p className="pb-why">{current.reason}</p>
            <h3>Scores</h3>
            <ul className="pb-scores">
              {FOLDERS.map((f, i) => {
                const score = current.scores.find((s) => s.folder === f.id)?.score ?? 0;
                return (
                  <li key={f.id}>
                    <button
                      type="button"
                      onClick={() => move(current.id, f.id)}
                      aria-label={`Ranger dans ${f.name}`}
                    >
                      <kbd>{i + 1}</kbd>
                      <span className="pb-sname">{f.name}</span>
                      <span className="pb-bar">
                        <span style={{ width: `${score * 100}%`, background: f.color }} />
                      </span>
                      <span className="pb-pct">{Math.round(score * 100)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {current.status === "à vérifier" && (
              <button type="button" className="pb-approve" onClick={() => approve(current.id)}>
                Valider {folderOf(current.folder).name} <kbd>↵</kbd>
              </button>
            )}
          </>
        )}
      </aside>

      {palette && current && (
        <div
          className="pb-palette-bg"
          onClick={() => setPalette(false)}
          onKeyDown={() => {}}
          role="presentation"
        >
          <div
            className="pb-palette"
            role="dialog"
            aria-label="Commandes"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={() => {}}
          >
            <input placeholder={`Ranger « ${current.subject} » dans…`} autoFocus />
            <ul>
              {FOLDERS.map((f) => (
                <li key={f.id}>
                  <button
                    type="button"
                    onClick={() => {
                      move(current.id, f.id);
                      setPalette(false);
                    }}
                  >
                    <Icon name="folder" size={14} /> Ranger dans {f.name} <small>{f.path}</small>
                  </button>
                </li>
              ))}
              <li>
                <button type="button" onClick={() => setPalette(false)}>
                  <Icon name="sort" size={14} /> Ouvrir les règles de tri
                </button>
              </li>
            </ul>
          </div>
        </div>
      )}

      {toast && (
        <div className="pb-toast" role="status">
          {toast.text}
          {toast.undo && (
            <button type="button" onClick={toast.undo}>
              Annuler <kbd>⌘Z</kbd>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
