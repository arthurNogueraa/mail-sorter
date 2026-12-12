// Coquille de l'app : barre latérale à 4 entrées (Activité, Règles de tri, Boîtes, Réglages), Catégories du
// jour, état du tri, et palette de commandes ⌘K pour aller partout au clavier.
import { createContext, type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { api, listOf } from "./api";
import { Icon, type IconName } from "./icons";
import { TaskProgress } from "./loading";
import { useShowImprovement } from "./preferences";
import { type SortingStatus, sortingStatus } from "./sorting-status";
import { cancelTask, type TaskView } from "./tasks";

type Link = { hash: string; label: string };
type Section = Link & { icon: IconName; children: Link[] };

/** Sections de la barre latérale. La rubrique « Amélioration » se masque dans Réglages > Général ; masquée, le
 * Banc d'essai reprend sa place sous les Règles de tri. */
export function sections(showImprovement: boolean): Section[] {
  return [
    {
      hash: "#/",
      label: "Activité",
      icon: "activity",
      children: [{ hash: "#/surveillance", label: "À surveiller" }],
    },
    {
      hash: "#/profils",
      label: "Règles de tri",
      icon: "rules",
      children: showImprovement ? [] : [{ hash: "#/banc", label: "Banc d'essai" }],
    },
    ...(showImprovement
      ? [
          {
            hash: "#/amelioration",
            label: "Amélioration",
            icon: "spark" as const,
            children: [
              { hash: "#/banc", label: "Banc d'essai" },
              { hash: "#/amelioration/ia", label: "Connexions IA" },
            ],
          },
        ]
      : []),
    { hash: "#/boites", label: "Boîtes", icon: "inbox", children: [] },
    {
      hash: "#/reglages",
      label: "Réglages",
      icon: "settings",
      children: [
        { hash: "#/fournisseurs", label: "Fournisseurs" },
        { hash: "#/securite", label: "Sécurité" },
      ],
    },
  ];
}

type Dashboard = {
  mailboxes: { active: boolean; state: { status: string }; nextRunAt: string | null }[];
  categoriesToday?: { path: string; count: number }[];
  pending?: number;
};

/** Événement émis quand un écran modifie des décisions (compteurs de la barre latérale à rafraîchir). */
export const DATA_CHANGED = "mail-sorter:data-changed";
export const notifyDataChanged = () => window.dispatchEvent(new Event(DATA_CHANGED));

/** Catégories du jour et état du tri, rafraîchis à chaque écran et toutes les 30 s. */
export function useSidebarData(hash: string) {
  const [data, setData] = useState<{
    categories: { path: string; count: number }[];
    status: SortingStatus;
    pending: number;
  }>({
    categories: [],
    status: { tone: "off", label: "" },
    pending: 0,
  });
  useEffect(() => {
    void hash;
    const load = () =>
      void api<Dashboard>("GET", "/api/dashboard").then((r) => {
        if (r.status !== 200) return;
        setData({
          categories: r.data.categoriesToday ?? [],
          status: sortingStatus(r.data.mailboxes, Date.now()),
          pending: r.data.pending ?? 0,
        });
      });
    load();
    const t = setInterval(load, 30_000);
    // Un écran a changé des données affichées ici (validation, correction) : on rafraîchit tout de suite.
    window.addEventListener(DATA_CHANGED, load);
    return () => {
      clearInterval(t);
      window.removeEventListener(DATA_CHANGED, load);
    };
  }, [hash]);
  return data;
}

export function Sidebar({
  hash,
  alertCount,
  onboarding,
  onSearch,
  onLogout,
}: {
  hash: string;
  alertCount: number;
  onboarding: boolean;
  onSearch: () => void;
  onLogout?: () => void;
}) {
  const { categories, status, pending } = useSidebarData(hash);
  const SECTIONS = sections(useShowImprovement());
  // Les sous-pages des Réglages (#/reglages/…) appartiennent à la section Réglages.
  const sectionOf = (h: string) =>
    SECTIONS.find((s) => s.hash === h || s.children.some((c) => c.hash === h)) ??
    (h.startsWith("#/reglages/") ? SECTIONS.find((s) => s.hash === "#/reglages") : undefined);
  const current = sectionOf(hash);
  return (
    <nav className="sidebar" aria-label="Navigation principale">
      <button type="button" className="search" onClick={onSearch}>
        <Icon name="search" size={14} />
        <span>Rechercher, aller à…</span>
        <kbd>⌘K</kbd>
      </button>
      {onboarding && (
        <a href="#/demarrage" className="nav-link" aria-current={hash === "#/demarrage" ? "page" : undefined}>
          <Icon name="flag" />
          Premiers pas
        </a>
      )}
      {SECTIONS.map((s) => (
        <div key={s.hash} className="nav-group">
          <a
            href={s.hash}
            className="nav-link"
            aria-current={hash === s.hash ? "page" : undefined}
            data-open={current === s ? "" : undefined}
          >
            <Icon name={s.icon} />
            {s.label}
            {s.hash === "#/" && pending > 0 && (
              <span className="badge accent" role="img" aria-label={`${pending} à valider`}>
                {pending}
              </span>
            )}
          </a>
          {s.children.map((c) => (
            <a
              key={c.hash}
              href={c.hash}
              className="nav-link sub"
              aria-current={hash === c.hash ? "page" : undefined}
            >
              {c.label}
              {c.hash === "#/surveillance" && alertCount > 0 && (
                <span
                  className="badge"
                  role="img"
                  aria-label={`${alertCount} alerte${alertCount > 1 ? "s" : ""}`}
                >
                  {alertCount}
                </span>
              )}
            </a>
          ))}
        </div>
      ))}
      {categories.length > 0 && (
        <section className="today" aria-label="Catégories du jour">
          <h3>Rangés aujourd'hui</h3>
          <ul>
            {categories.slice(0, 8).map((c) => (
              <li key={c.path} title={c.path}>
                <Icon name="folder" size={14} />
                <span>{c.path.split(" > ").at(-1)}</span>
                <span className="count">{c.count}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <footer className="sidebar-foot">
        <ActiveTasks />
        {status.label && (
          <p className={`status ${status.tone}`} data-testid="sorting-status">
            <span className="dot" aria-hidden="true" />
            {status.label}
          </p>
        )}
        {onLogout && (
          <button type="button" className="link" onClick={onLogout}>
            <Icon name="logout" size={14} />
            Se déconnecter
          </button>
        )}
      </footer>
    </nav>
  );
}

export type Command = { id: string; label: string; hint?: string; run: () => void };

/** Un écran publie ici ses commandes du moment (ex. « Ranger dans … » pour l'email choisi). */
export const ScreenCommands = createContext<(commands: Command[]) => void>(() => {});

/** Commandes de la palette : tous les écrans, plus les actions passées en paramètre. */
export function navigationCommands(showImprovement: boolean): Command[] {
  return sections(showImprovement).flatMap((s) => [
    { id: s.hash, label: s.label, hint: "Aller à", run: () => (window.location.hash = s.hash) },
    ...s.children.map((c) => ({
      id: c.hash,
      label: c.label,
      hint: s.label,
      run: () => {
        window.location.hash = c.hash;
      },
    })),
  ]);
}

const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** Palette ⌘K : filtre au fil de la frappe (accents ignorés), ↑↓ pour choisir, Entrée pour lancer, Échap pour fermer. */
export function CommandPalette({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const shown = useMemo(() => {
    // Correspondances sur le libellé d'abord, puis sur la section (« reglages » → Réglages, puis Sécurité…).
    const q = normalize(query.trim());
    const byLabel = commands.filter((c) => normalize(c.label).includes(q));
    return [
      ...byLabel,
      ...commands.filter((c) => !byLabel.includes(c) && normalize(c.hint ?? "").includes(q)),
    ];
  }, [commands, query]);
  useEffect(() => input.current?.focus(), []);
  function run(c: Command | undefined) {
    if (!c) return;
    onClose();
    c.run();
  }
  function key(e: KeyboardEvent) {
    if (e.key === "Escape") onClose();
    else if (e.key === "ArrowDown") {
      e.preventDefault();
      setIndex((i) => Math.min(i + 1, shown.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      run(shown[index]);
    }
  }
  return (
    <div className="palette-backdrop">
      <button
        type="button"
        className="palette-scrim"
        aria-label="Fermer la palette"
        tabIndex={-1}
        onClick={onClose}
      />
      <div className="palette" role="dialog" aria-modal="true" aria-label="Palette de commandes">
        <input
          ref={input}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          onKeyDown={key}
          placeholder="Aller à un écran ou lancer une action…"
          aria-label="Commande"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={shown[index] ? `cmd-${index}` : undefined}
        />
        <div id="palette-list" role="listbox" aria-label="Commandes" className="palette-list">
          {shown.length === 0 && <p className="empty">Aucune commande ne correspond.</p>}
          {shown.map((c, i) => (
            <div
              key={c.id}
              id={`cmd-${i}`}
              role="option"
              tabIndex={-1}
              aria-selected={i === index}
              onMouseEnter={() => setIndex(i)}
              onClick={() => run(c)}
              onKeyDown={key}
            >
              <Icon name="arrow" size={14} />
              <span>{c.label}</span>
              {c.hint && <small>{c.hint}</small>}
            </div>
          ))}
        </div>
        <p className="palette-help">
          <kbd>↑</kbd> <kbd>↓</kbd> choisir · <kbd>↵</kbd> ouvrir · <kbd>Échap</kbd> fermer
        </p>
      </div>
    </div>
  );
}

/** ⌘K (macOS) ou Ctrl+K ouvre ou ferme la palette, où que soit le focus. */
export function usePaletteShortcut(toggle: () => void) {
  useEffect(() => {
    const on = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        toggle();
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [toggle]);
}

/** Tâches de fond en cours (tri, aperçu, import), visibles depuis n'importe quel écran. */
function ActiveTasks() {
  const [running, setRunning] = useState<TaskView[]>([]);
  useEffect(() => {
    let stop = false;
    const load = async () => {
      const r = await api<TaskView[]>("GET", "/api/tasks");
      if (!stop) setRunning(listOf<TaskView>(r.data).filter((t) => t.status === "running"));
    };
    void load();
    const t = setInterval(load, 3000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, []);
  if (running.length === 0) return null;
  return (
    <ul className="active-tasks" aria-label="Tâches en cours">
      {running.map((t) => (
        <li key={t.id}>
          <TaskProgress task={t} label={t.label} onCancel={() => void cancelTask(t.id)} />
        </li>
      ))}
    </ul>
  );
}
