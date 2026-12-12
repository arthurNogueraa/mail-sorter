import type { Database } from "bun:sqlite";
import { buildDecisionRequest, categoryPath, nextSlot, type ProfileContent } from "@mail-sorter/core";
import type { CostService } from "../costs/cost-service";
import type { MailboxService } from "../mailboxes/mailbox-service";
import { profileProviders } from "../passages/passage-service";

export type JournalFilters = {
  mailboxId?: number;
  category?: string;
  /** « stay » pour « rester en place », sinon le premier segment du dossier de destination. */
  action?: string;
  status?: string;
  from?: string;
  to?: string;
  /** Recherche dans l'expéditeur ou le sujet. */
  q?: string;
  /**
   * Vues de l'Activité : « review » = laissé en place faute de certitude (à vérifier), « sorted » = rangé ou
   * rangeable (simulation), « kept » = laissé en vue parce que sa Catégorie reste en place.
   */
  view?: "pending" | "review" | "sorted" | "kept";
  limit?: number;
};

type Row = {
  id: number;
  mailbox_id: number;
  mailbox_name: string;
  folder: string;
  subject: string;
  from_text: string;
  received_at: string;
  profile_id: number;
  profile_version: number;
  status: string;
  retained: string;
  scores: string;
  justification: string;
  action: string | null;
  model: string | null;
  error: string | null;
  duration_ms: number;
  created_at: string;
  destination: string | null;
  undone_at: string | null;
  prompt: string | null;
  corrected_at: string | null;
};

const view = (r: Row) => ({
  id: r.id,
  mailbox: { id: r.mailbox_id, name: r.mailbox_name },
  folder: r.folder,
  subject: r.subject,
  from: r.from_text,
  receivedAt: r.received_at,
  profileId: r.profile_id,
  profileVersion: r.profile_version,
  status: r.status,
  retained: JSON.parse(r.retained) as { id: string; path: string }[],
  scores: JSON.parse(r.scores) as Record<string, number>,
  justification: r.justification,
  action: r.action ? JSON.parse(r.action) : null,
  model: r.model,
  error: r.error,
  durationMs: r.duration_ms,
  createdAt: r.created_at,
  destination: r.destination,
  undoneAt: r.undone_at,
  correctedAt: r.corrected_at,
});

const SELECT = "SELECT d.*, m.name AS mailbox_name FROM decisions d JOIN mailboxes m ON m.id = d.mailbox_id";

export class JournalService {
  constructor(
    private readonly db: Database,
    private readonly mailboxes: MailboxService,
    private readonly now: () => number,
    private readonly timezone: () => string,
    private readonly costs?: CostService,
  ) {}

  list(f: JournalFilters): ReturnType<typeof view>[] {
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (f.mailboxId) {
      where.push("d.mailbox_id = ?");
      params.push(f.mailboxId);
    }
    if (f.category) {
      where.push("EXISTS (SELECT 1 FROM json_each(d.retained) WHERE json_extract(value, '$.id') = ?)");
      params.push(f.category);
    }
    if (f.action === "stay") where.push("json_extract(d.action, '$.kind') = 'stay'");
    else if (f.action) {
      where.push("json_extract(d.action, '$.folder[0]') = ?");
      params.push(f.action);
    }
    if (f.status) {
      where.push("d.status = ?");
      params.push(f.status);
    }
    if (f.from) {
      where.push("d.created_at >= ?");
      params.push(new Date(f.from).toISOString());
    }
    if (f.to) {
      where.push("d.created_at < ?");
      params.push(new Date(Date.parse(f.to) + 86_400_000).toISOString());
    }
    if (f.view === "pending") where.push("d.status = 'proposed'");
    else if (f.view === "review")
      where.push("d.status IN ('kept', 'simulated') AND json_extract(d.action, '$.reason') = 'uncertain'");
    else if (f.view === "sorted")
      where.push("d.status IN ('applied', 'simulated') AND json_extract(d.action, '$.kind') = 'move'");
    else if (f.view === "kept")
      where.push("d.status IN ('kept', 'simulated') AND json_extract(d.action, '$.reason') = 'category'");
    if (f.q) {
      where.push("(d.subject LIKE ? OR d.from_text LIKE ?)");
      params.push(`%${f.q}%`, `%${f.q}%`);
    }
    params.push(Math.min(f.limit ?? 200, 1000));
    return this.db
      .query<Row, (string | number)[]>(
        `${SELECT}${where.length ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY d.id DESC LIMIT ?`,
      )
      .all(...params)
      .map(view);
  }

  get(id: number) {
    const r = this.db.query<Row, [number]>(`${SELECT} WHERE d.id = ?`).get(id);
    if (!r) return null;
    const version = this.db
      .query<{ content: string }, [number, number]>(
        "SELECT content FROM profile_versions WHERE profile_id = ? AND number = ?",
      )
      .get(r.profile_id, r.profile_version);
    const content = version ? (JSON.parse(version.content) as ProfileContent) : null;
    const system = content ? buildDecisionRequest(content, "").system : null;
    // Chemins lisibles des Catégories de la Version utilisée (les scores sont indexés par identifiant).
    const categoryPaths = Object.fromEntries(
      (content?.categories ?? []).map((c) => [c.id, categoryPath(content?.categories ?? [], c.id)]),
    );
    return { ...view(r), categoryPaths, prompt: { system, user: r.prompt } };
  }

  /** Début de la journée en cours, dans le fuseau réglé. */
  startOfToday(): string {
    const midnight = nextSlot("0 0 * * *", new Date(this.now() - 86_400_000), this.timezone());
    return (midnight ?? new Date(this.now())).toISOString();
  }

  /** Contenu de la dernière Version d'un Profil (pour connaître ses Fournisseurs). */
  private profileContent(profileId: number): ProfileContent | null {
    const v = this.db
      .query<{ content: string }, [number]>(
        "SELECT content FROM profile_versions WHERE profile_id = ? ORDER BY number DESC LIMIT 1",
      )
      .get(profileId);
    return v ? (JSON.parse(v.content) as ProfileContent) : null;
  }

  dashboard() {
    const since = this.startOfToday();
    const counts = Object.fromEntries(
      this.db
        .query<{ status: string; n: number }, [string]>(
          "SELECT status, COUNT(*) AS n FROM decisions WHERE created_at >= ? GROUP BY status",
        )
        .all(since)
        .map((r) => [r.status, r.n]),
    );
    const failedToday = new Map(
      this.db
        .query<{ mailbox_id: number; n: number }, [string]>(
          "SELECT mailbox_id, COUNT(*) AS n FROM decisions WHERE status = 'failed' AND created_at >= ? GROUP BY mailbox_id",
        )
        .all(since)
        .map((r) => [r.mailbox_id, r.n]),
    );
    const mailboxes = this.mailboxes.list().map((m) => {
      const last = this.db
        .query<{ at: string | null }, [number]>(
          "SELECT MAX(finished_at) AS at FROM jobs WHERE mailbox_id = ? AND status IN ('done', 'failed')",
        )
        .get(m.id);
      const alerts: string[] = [];
      if (!m.active) alerts.push("Boîte non activée");
      if (!m.profile) alerts.push("Aucun Profil actif");
      if (m.state.status === "paused") alerts.push(`En pause : ${m.state.reason}`);
      const failed = failedToday.get(m.id) ?? 0;
      if (failed) alerts.push(`${failed} décision${failed > 1 ? "s" : ""} en échec aujourd'hui`);
      const profileContent = m.profile ? this.profileContent(m.profile.id) : null;
      if (profileContent && this.costs) alerts.push(...this.costs.alerts(profileProviders(profileContent)));
      return {
        id: m.id,
        name: m.name,
        profile: m.profile,
        mode: m.mode,
        active: m.active,
        state: m.state,
        lastPassageAt: last?.at ?? null,
        nextRunAt: m.nextRunAt,
        alerts,
      };
    });
    return {
      mailboxes,
      today: {
        sorted: counts.applied ?? 0,
        keptInPlace: counts.kept ?? 0,
        simulated: counts.simulated ?? 0,
        failed: counts.failed ?? 0,
      },
      latest: this.list({ from: since, limit: 5 }),
      categoriesToday: this.categoriesSince(since),
      /** Propositions en attente de validation (toutes dates). */
      pending:
        this.db
          .query<{ n: number }, []>("SELECT COUNT(*) AS n FROM decisions WHERE status = 'proposed'")
          .get()?.n ?? 0,
      costs: { month: this.costs?.monthTotal() ?? 0 },
    };
  }

  /** Emails rangés (ou qui le seraient, en simulation) depuis `since`, par première Catégorie retenue. */
  private categoriesSince(since: string): { path: string; count: number }[] {
    const counts = new Map<string, number>();
    const rows = this.db
      .query<{ retained: string }, [string]>(
        "SELECT retained FROM decisions WHERE created_at >= ? AND status IN ('applied', 'simulated')",
      )
      .all(since);
    for (const r of rows) {
      const path = (JSON.parse(r.retained) as { path?: string }[])[0]?.path;
      if (path) counts.set(path, (counts.get(path) ?? 0) + 1);
    }
    return [...counts]
      .map(([path, count]) => ({ path, count }))
      .sort((a, b) => b.count - a.count || a.path.localeCompare(b.path, "fr"));
  }
}
