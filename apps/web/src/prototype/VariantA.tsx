// PROTOTYPE · Variante A « Épuré » : clair, aéré, façon app Apple. Flux chronologique, section « À vérifier »
// en tête, une ligne s'ouvre pour montrer le pourquoi et corriger en un geste.
import { useState } from "react";
import { FOLDERS, folderOf, type Mail, STATS } from "./data";
import { Icon, initials, useMails } from "./shared";

const TABS = [
  { id: "home", label: "Accueil", icon: "home" },
  { id: "sort", label: "Tri", icon: "sort" },
  { id: "inbox", label: "Boîtes", icon: "inbox" },
  { id: "gear", label: "Réglages", icon: "gear" },
] as const;

export function VariantA() {
  const { mails, move, approve, toast } = useMails();
  const [open, setOpen] = useState<string | null>(null);
  const pending = mails.filter((m) => m.status === "à vérifier");
  const groups = ["Il y a quelques minutes", "Ce matin", "Hier"] as const;
  return (
    <div className="pa">
      <header className="pa-top">
        <div className="pa-brand">
          <span className="pa-logo" aria-hidden="true">
            <Icon name="check" size={14} />
          </span>
          mail-sorter
        </div>
        <nav className="pa-tabs" aria-label="Navigation principale">
          {TABS.map((t) => (
            <a key={t.id} href="#/" aria-current={t.id === "home" ? "page" : undefined}>
              <Icon name={t.icon} size={17} />
              <span>{t.label}</span>
            </a>
          ))}
        </nav>
        <div className="pa-live">
          <span className="pa-dot" /> Tri actif
        </div>
      </header>

      <main className="pa-main">
        <h1>Aujourd'hui</h1>
        <p className="pa-sub">
          {STATS.today} emails rangés pour vous.{" "}
          {pending.length > 0
            ? `${pending.length === 1 ? "Un attend" : `${pending.length} attendent`} votre avis.`
            : "Rien à vérifier."}
        </p>

        {pending.length > 0 && (
          <section className="pa-review" aria-label="À vérifier">
            {pending.map((m) => {
              const [first, second] = m.scores;
              return (
                <article key={m.id} className="pa-card">
                  <div className="pa-card-head">
                    <Avatar mail={m} />
                    <div>
                      <strong>{m.from}</strong>
                      <p>{m.subject}</p>
                    </div>
                  </div>
                  <p className="pa-question">{m.reason}</p>
                  <div className="pa-choices">
                    <button type="button" className="pa-primary" onClick={() => approve(m.id)}>
                      <FolderDot id={first.folder} /> {folderOf(first.folder).name}
                    </button>
                    {second && (
                      <button type="button" onClick={() => move(m.id, second.folder)}>
                        <FolderDot id={second.folder} /> {folderOf(second.folder).name}
                      </button>
                    )}
                    <FolderMenu label="Autre…" onPick={(f) => move(m.id, f)} />
                  </div>
                </article>
              );
            })}
          </section>
        )}

        {groups.map((g) => {
          const list = mails.filter((m) => m.group === g && m.status !== "à vérifier");
          if (list.length === 0) return null;
          return (
            <section key={g} className="pa-group" aria-label={g}>
              <h2>{g}</h2>
              <ul>
                {list.map((m) => (
                  <li key={m.id} className={open === m.id ? "open" : undefined}>
                    <button
                      type="button"
                      className="pa-row"
                      onClick={() => setOpen(open === m.id ? null : m.id)}
                    >
                      <Avatar mail={m} />
                      <span className="pa-text">
                        <strong>{m.from}</strong>
                        <span>{m.subject}</span>
                      </span>
                      <span className="pa-chip">
                        <FolderDot id={m.folder} />
                        {m.status === "laissé" ? "Laissé en vue" : folderOf(m.folder).name}
                      </span>
                      <time>{m.time}</time>
                    </button>
                    {open === m.id && (
                      <div className="pa-detail">
                        <p className="pa-snippet">{m.snippet}</p>
                        <p className="pa-why">
                          <span>Pourquoi</span> {m.reason}
                        </p>
                        <div className="pa-choices">
                          <span className="pa-label">Pas au bon endroit ?</span>
                          {FOLDERS.filter((f) => f.id !== m.folder)
                            .slice(0, 4)
                            .map((f) => (
                              <button key={f.id} type="button" onClick={() => move(m.id, f.id)}>
                                <FolderDot id={f.id} /> {f.name}
                              </button>
                            ))}
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </main>

      {toast && (
        <div className="pa-toast" role="status">
          {toast.text}
          {toast.undo && (
            <button type="button" onClick={toast.undo}>
              Annuler
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Avatar({ mail }: { mail: Mail }) {
  return (
    <span
      className="pa-avatar"
      style={{ background: `${folderOf(mail.folder).color}22`, color: folderOf(mail.folder).color }}
    >
      {initials(mail.from)}
    </span>
  );
}

function FolderDot({ id }: { id: string }) {
  return <span className="pa-fdot" style={{ background: folderOf(id).color }} />;
}

function FolderMenu({ label, onPick }: { label: string; onPick: (folder: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="pa-menu">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}>
        {label}
      </button>
      {open && (
        <span className="pa-menu-list" role="menu">
          {FOLDERS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onPick(f.id);
              }}
            >
              <FolderDot id={f.id} /> {f.name}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}
