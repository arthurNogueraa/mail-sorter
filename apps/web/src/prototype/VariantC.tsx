// PROTOTYPE · Variante C « Récit » : clair, de grands chiffres en tête, puis les emails regroupés par dossier
// d'arrivée (et non par heure). Un clic ouvre une feuille latérale avec le pourquoi et la correction.
import { useState } from "react";
import { FOLDERS, folderOf, type Mail, STATS } from "./data";
import { Icon, initials, useMails } from "./shared";

export function VariantC() {
  const { mails, move, approve, toast } = useMails();
  const [sheet, setSheet] = useState<Mail | null>(null);
  const pending = mails.filter((m) => m.status === "à vérifier");
  const byFolder = FOLDERS.map((f) => ({
    folder: f,
    list: mails.filter((m) => m.folder === f.id && m.status !== "à vérifier"),
  })).filter((g) => g.list.length > 0);
  const hours = Math.floor(STATS.minutesSaved / 60);
  const minutes = STATS.minutesSaved % 60;

  return (
    <div className="pc">
      <header className="pc-top">
        <strong className="pc-brand">mail-sorter</strong>
        <nav aria-label="Navigation principale">
          <a href="#/" aria-current="page">
            Accueil
          </a>
          <a href="#/">Tri</a>
          <a href="#/">Boîtes</a>
          <a href="#/">Réglages</a>
        </nav>
      </header>

      <main className="pc-main">
        <section className="pc-hero" aria-label="Ce mois-ci">
          <div>
            <p className="pc-kicker">Décembre</p>
            <p className="pc-big">{STATS.month.toLocaleString("fr-FR")}</p>
            <p className="pc-cap">emails rangés sans que vous y touchiez</p>
          </div>
          <dl>
            <div>
              <dt>Temps gagné</dt>
              <dd>
                {hours} h {String(minutes).padStart(2, "0")}
              </dd>
            </div>
            <div>
              <dt>Coût</dt>
              <dd>{STATS.costMonth.toFixed(2).replace(".", ",")} €</dd>
            </div>
            <div>
              <dt>État</dt>
              <dd className="pc-ok">
                <span /> Tout tourne
              </dd>
            </div>
          </dl>
        </section>

        {pending.length > 0 && (
          <section className="pc-pending" aria-label="À vérifier">
            <h2>Deux secondes ?</h2>
            <div className="pc-strip">
              {pending.map((m) => {
                const [a, b] = m.scores;
                return (
                  <article key={m.id}>
                    <p>
                      <strong>{m.from}</strong> · {m.subject}
                    </p>
                    <p className="pc-ask">
                      Plutôt <b>{folderOf(a.folder).name}</b> ou <b>{folderOf(b?.folder ?? "inbox").name}</b>{" "}
                      ?
                    </p>
                    <div>
                      <button type="button" onClick={() => approve(m.id)}>
                        {folderOf(a.folder).name}
                      </button>
                      <button type="button" onClick={() => move(m.id, b?.folder ?? "inbox")}>
                        {folderOf(b?.folder ?? "inbox").name}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        <section aria-label="Aujourd'hui, par dossier">
          <h2 className="pc-h2">Aujourd'hui, par dossier</h2>
          <div className="pc-grid">
            {byFolder.map(({ folder, list }) => (
              <article key={folder.id} className="pc-folder" style={{ ["--c" as string]: folder.color }}>
                <header>
                  <span className="pc-ficon">
                    <Icon name={folder.id === "inbox" ? "inbox" : "folder"} size={16} />
                  </span>
                  <div>
                    <h3>{folder.name}</h3>
                    <p>{folder.id === "inbox" ? "Gardés en vue dans la boîte de réception" : folder.path}</p>
                  </div>
                  <span className="pc-n">{list.length}</span>
                </header>
                <ul>
                  {list.map((m) => (
                    <li key={m.id}>
                      <button type="button" onClick={() => setSheet(m)}>
                        <span className="pc-av">{initials(m.from)}</span>
                        <span className="pc-t">
                          <b>{m.from}</b>
                          <span>{m.subject}</span>
                        </span>
                        <time>{m.time}</time>
                      </button>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>
      </main>

      {sheet && (
        <div className="pc-sheet-bg" onClick={() => setSheet(null)} onKeyDown={() => {}} role="presentation">
          <aside
            className="pc-sheet"
            aria-label="Détail"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={() => {}}
          >
            <button type="button" className="pc-close" onClick={() => setSheet(null)} aria-label="Fermer">
              <Icon name="close" />
            </button>
            <p className="pc-kicker">{sheet.from}</p>
            <h2>{sheet.subject}</h2>
            <p className="pc-snip">{sheet.snippet}</p>
            <div className="pc-why">
              <p className="pc-kicker">Rangé dans {folderOf(sheet.folder).name}, parce que</p>
              <p>{sheet.reason}</p>
            </div>
            <p className="pc-kicker">Pas au bon endroit ?</p>
            <div className="pc-move">
              {FOLDERS.filter((f) => f.id !== sheet.folder).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  style={{ ["--c" as string]: f.color }}
                  onClick={() => {
                    move(sheet.id, f.id);
                    setSheet(null);
                  }}
                >
                  {f.name}
                </button>
              ))}
            </div>
          </aside>
        </div>
      )}

      {toast && (
        <div className="pc-toast" role="status">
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
