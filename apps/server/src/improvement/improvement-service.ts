// Pistes d'amélioration : pour chaque Profil qui a trié ces 30 derniers jours, où il se trompe (Corrections,
// Annulations, emails laissés « À vérifier ») et quoi faire. Calculé à la demande depuis le journal des
// décisions : rien n'est stocké en plus.
import type { Database } from "bun:sqlite";
import type { ProfileService } from "../profiles/profile-service";

export const IMPROVEMENT_DAYS = 30;

export type Tip = {
  kind: "confusion" | "uncertain" | "examples" | "bench";
  text: string;
};

export type ProfileImprovement = {
  profileId: number;
  name: string;
  /** Emails décidés (pannes exclues). */
  sorted: number;
  /** Rangés ailleurs par l'utilisateur (« Ranger ailleurs », refus d'une Proposition). */
  corrected: number;
  /** Actions annulées par l'utilisateur. */
  undone: number;
  /** Laissés en place faute de certitude. */
  uncertain: number;
  /** (corrigés + annulés) / triés. */
  errorRate: number;
  pinnedExamples: number;
  threshold: number;
  /** Corrections les plus fréquentes : Catégorie choisie par le Profil → Catégorie voulue (null = laisser). */
  topCorrections: { from: string; to: string | null; count: number }[];
  tips: Tip[];
};

type Row = {
  profile_id: number;
  status: string;
  retained: string;
  action: string | null;
  corrected_at: string | null;
  correction_previous: string | null;
};

const firstPath = (json: string | null | undefined): string | null => {
  try {
    const list = JSON.parse(json ?? "[]") as { path?: string }[];
    return list[0]?.path ?? null;
  } catch {
    return null;
  }
};

const pct = (x: number) => `${Math.round(x * 100)} %`;

export class ImprovementService {
  constructor(
    private readonly db: Database,
    private readonly profiles: ProfileService,
    private readonly now: () => number,
  ) {}

  list(): { days: number; profiles: ProfileImprovement[] } {
    const since = new Date(this.now() - IMPROVEMENT_DAYS * 86_400_000).toISOString();
    const rows = this.db
      .query<Row, [string]>(
        `SELECT profile_id, status, retained, action, corrected_at, correction_previous FROM decisions
         WHERE created_at >= ? AND status != 'failed'`,
      )
      .all(since);
    const byProfile = new Map<number, Row[]>();
    for (const r of rows) byProfile.set(r.profile_id, [...(byProfile.get(r.profile_id) ?? []), r]);

    const out: ProfileImprovement[] = [];
    for (const [profileId, list] of byProfile) {
      const profile = this.profiles.get(profileId);
      if (!profile) continue;
      const content = profile.version.content;
      const corrected = list.filter((r) => r.corrected_at !== null);
      const undone = list.filter((r) => r.status === "undone").length;
      const uncertain = list.filter((r) => {
        try {
          return (JSON.parse(r.action ?? "null") as { reason?: string } | null)?.reason === "uncertain";
        } catch {
          return false;
        }
      }).length;
      const pairs = new Map<string, { from: string; to: string | null; count: number }>();
      for (const r of corrected) {
        let previous: { retained?: string } = {};
        try {
          previous = JSON.parse(r.correction_previous ?? "{}");
        } catch {}
        const from = firstPath(previous.retained);
        const to = firstPath(r.retained);
        if (!from || from === to) continue;
        const key = `${from}\u0000${to ?? ""}`;
        const pair = pairs.get(key) ?? { from, to, count: 0 };
        pair.count++;
        pairs.set(key, pair);
      }
      const topCorrections = [...pairs.values()]
        .sort((a, b) => b.count - a.count || a.from.localeCompare(b.from))
        .slice(0, 5);
      const sorted = list.length;
      const errorRate = sorted ? (corrected.length + undone) / sorted : 0;
      const pinnedExamples = content.pinnedExamples?.length ?? 0;
      out.push({
        profileId,
        name: profile.name,
        sorted,
        corrected: corrected.length,
        undone,
        uncertain,
        errorRate,
        pinnedExamples,
        threshold: content.threshold,
        topCorrections,
        tips: tips({
          sorted,
          errorRate,
          uncertain,
          topCorrections,
          pinnedExamples,
          threshold: content.threshold,
        }),
      });
    }
    out.sort((a, b) => b.errorRate - a.errorRate || b.sorted - a.sorted);
    return { days: IMPROVEMENT_DAYS, profiles: out };
  }
}

/** Conseils concrets, du plus utile au moins utile. */
function tips(s: {
  sorted: number;
  errorRate: number;
  uncertain: number;
  topCorrections: ProfileImprovement["topCorrections"];
  pinnedExamples: number;
  threshold: number;
}): Tip[] {
  const out: Tip[] = [];
  const top = s.topCorrections[0];
  if (top && top.count >= 2) {
    out.push({
      kind: "confusion",
      text: top.to
        ? `${top.count} emails rangés dans « ${top.from} » allaient dans « ${top.to} » : précisez la description de ces deux Catégories.`
        : `${top.count} emails rangés dans « ${top.from} » devaient rester dans la boîte : précisez ce qui n'en fait pas partie.`,
    });
  }
  if (s.sorted >= 5 && s.uncertain / s.sorted >= 0.2) {
    out.push({
      kind: "uncertain",
      text: `${pct(s.uncertain / s.sorted)} des emails restent « À vérifier » : décrivez mieux les Catégories, ou baissez le seuil de certitude (${pct(s.threshold)} aujourd'hui).`,
    });
  }
  if (s.errorRate >= 0.1 && s.pinnedExamples < 5) {
    out.push({
      kind: "examples",
      text: "Corrigez quelques emails avec « Ranger ailleurs » : chaque correction devient un exemple que le Profil suit ensuite.",
    });
  }
  if (s.errorRate >= 0.1) {
    out.push({
      kind: "bench",
      text: "Mesurez la justesse au Banc d'essai avant et après vos changements, sur les mêmes emails.",
    });
  }
  return out;
}
