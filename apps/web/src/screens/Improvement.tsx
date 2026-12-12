// Rubrique « Amélioration » : où chaque Profil se trompe (30 derniers jours) et quoi faire, puis les outils pour
// l'affiner (Banc d'essai, Connexions IA). Masquable dans Réglages > Général.
import { useEffect, useState } from "react";
import { api } from "../api";
import { Icon } from "../icons";
import { EmptyIllustration } from "../illustrations";
import { Skeleton } from "../loading";
import { McpSection } from "./Mcp";

type Tip = { kind: "confusion" | "uncertain" | "examples" | "bench"; text: string };
type ProfileImprovement = {
  profileId: number;
  name: string;
  sorted: number;
  corrected: number;
  undone: number;
  uncertain: number;
  errorRate: number;
  pinnedExamples: number;
  threshold: number;
  topCorrections: { from: string; to: string | null; count: number }[];
  tips: Tip[];
};
type Improvement = { days: number; profiles: ProfileImprovement[] };

const TIP_ACTION: Record<Tip["kind"], { href: string; label: string }> = {
  confusion: { href: "#/profils", label: "Ouvrir les Règles de tri" },
  uncertain: { href: "#/profils", label: "Revoir le Profil" },
  examples: { href: "#/", label: "Corriger dans l'Activité" },
  bench: { href: "#/banc", label: "Ouvrir le Banc d'essai" },
};

const percent = (x: number) => `${Math.round(x * 100)} %`;
const leaf = (path: string) => path.split(" > ").at(-1) ?? path;

/** Qualité perçue d'un Profil, d'après son taux d'erreur. */
function health(p: ProfileImprovement): { tone: "ok" | "warn" | "err"; label: string } {
  if (p.errorRate >= 0.2) return { tone: "err", label: "À reprendre" };
  if (p.errorRate >= 0.08 || p.tips.length > 0) return { tone: "warn", label: "Peut mieux faire" };
  return { tone: "ok", label: "Fiable" };
}

function Head() {
  return (
    <header className="page-head">
      <div>
        <h1>Amélioration</h1>
        <p className="muted">
          Où vos règles de tri se trompent, et comment les affiner. Chaque correction que vous faites sert
          d'exemple au Profil.
        </p>
      </div>
    </header>
  );
}

export function ImprovementScreen() {
  const [data, setData] = useState<Improvement | null>(null);
  useEffect(() => {
    void api<Improvement>("GET", "/api/improvement").then((r) => {
      if (r.status === 200) setData(r.data);
    });
  }, []);
  return (
    <>
      <Head />
      {!data ? (
        <Skeleton rows={3} label="Calcul des pistes…" />
      ) : data.profiles.length === 0 ? (
        <section className="empty-state">
          <EmptyIllustration kind="rules" />
          <h2>Rien à améliorer pour l'instant</h2>
          <p className="muted">
            Les pistes apparaissent dès qu'un Profil a trié des emails : chaque correction, annulation ou
            email laissé « À vérifier » indique où il hésite.
          </p>
        </section>
      ) : (
        <div className="improvement-list">
          {data.profiles.map((p) => (
            <ProfileCard key={p.profileId} p={p} days={data.days} />
          ))}
        </div>
      )}
      <section className="card wide assistant-hint" aria-label="Demander à un assistant">
        <span className="assistant-icon" aria-hidden="true">
          <Icon name="spark" size={18} />
        </span>
        <div className="grow">
          <h2>Confier l'analyse à Claude</h2>
          <p className="muted">
            Avec une Connexion IA, Claude lit ces pistes, propose une nouvelle Version du Profil et l'essaie
            avec un Aperçu. Vous gardez la main sur l'activation.
          </p>
        </div>
        <a className="button secondary" href="#/amelioration/ia">
          Connexions IA
        </a>
      </section>
    </>
  );
}

function ProfileCard({ p, days }: { p: ProfileImprovement; days: number }) {
  const h = health(p);
  const stats: { label: string; value: string; hint: string }[] = [
    { label: "Triés", value: String(p.sorted), hint: `sur ${days} jours` },
    { label: "Erreurs", value: percent(p.errorRate), hint: "corrigés ou annulés" },
    { label: "Corrigés", value: String(p.corrected), hint: "rangés ailleurs" },
    { label: "Annulés", value: String(p.undone), hint: "action défaite" },
    { label: "À vérifier", value: String(p.uncertain), hint: `seuil ${percent(p.threshold)}` },
    { label: "Exemples", value: String(p.pinnedExamples), hint: "épinglés" },
  ];
  return (
    <article className="card wide improvement" aria-label={`Pistes pour ${p.name}`}>
      <header className="improvement-head">
        <h2>{p.name}</h2>
        <span className={`health ${h.tone}`}>
          <span className="dot" aria-hidden="true" />
          {h.label}
        </span>
      </header>
      <dl className="stat-grid">
        {stats.map((s) => (
          <div key={s.label}>
            <dt>{s.label}</dt>
            <dd>{s.value}</dd>
            <span className="muted small">{s.hint}</span>
          </div>
        ))}
      </dl>
      {p.topCorrections.length > 0 && (
        <>
          <h3>Corrections les plus fréquentes</h3>
          <ul className="confusions">
            {p.topCorrections.map((c) => (
              <li key={`${c.from}>${c.to}`}>
                <span title={c.from}>{leaf(c.from)}</span>
                <Icon name="arrow" size={14} />
                <span title={c.to ?? undefined}>{c.to ? leaf(c.to) : "laisser dans la boîte"}</span>
                <span className="count">×{c.count}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {p.tips.length > 0 ? (
        <>
          <h3>Pistes</h3>
          <ul className="tips">
            {p.tips.map((t) => (
              <li key={t.kind}>
                <p>{t.text}</p>
                <a href={TIP_ACTION[t.kind].href}>{TIP_ACTION[t.kind].label}</a>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="muted small">Aucune piste : ce Profil range comme vous le feriez.</p>
      )}
    </article>
  );
}

/** Connexions IA, présentées dans la rubrique Amélioration (même contenu que dans les Réglages). */
export function ImprovementAiScreen() {
  return (
    <>
      <Head />
      <McpSection />
    </>
  );
}
