import type { Database } from "bun:sqlite";
import { buildDecisionRequest, prepareEmailInput } from "@mail-sorter/core";
import { NO_CONTROL } from "../tasks/task-service";
import type { PassageContext, PassageService } from "./passage-service";

type Item = { folder: string; uidValidity: string; uid: number };
type Row = {
  id: number;
  mailbox_id: number;
  since: string;
  status: "running" | "paused" | "cancelled" | "done";
  batch_size: number;
  pause_seconds: number;
  items: string;
  total: number;
  position: number;
  decided: number;
  failed: number;
  created_at: string;
  next_batch_at: string | null;
  finished_at: string | null;
};
export type BackfillView = {
  id: number;
  mailboxId: number;
  since: string;
  status: Row["status"];
  batchSize: number;
  pauseSeconds: number;
  total: number;
  position: number;
  decided: number;
  failed: number;
  createdAt: string;
  nextBatchAt: string | null;
  finishedAt: string | null;
};
export type BackfillEstimate = { count: number; estimatedTokens: number; simulation: boolean };
type Fail = { ok: false; status: 404 | 409 | 502; error: string };

const view = (r: Row): BackfillView => ({
  id: r.id,
  mailboxId: r.mailbox_id,
  since: r.since,
  status: r.status,
  batchSize: r.batch_size,
  pauseSeconds: r.pause_seconds,
  total: r.total,
  position: r.position,
  decided: r.decided,
  failed: r.failed,
  createdAt: r.created_at,
  nextBatchAt: r.next_batch_at,
  finishedAt: r.finished_at,
});

/** UIDVALIDITY du dossier sélectionné (`mailbox` vaut false hors sélection). */
function openedUidValidity(ctx: PassageContext): string | null {
  const box = ctx.client.mailbox;
  return box ? String(box.uidValidity) : null;
}

/** Jetons d'entrée approximatifs pour un email (≈ 4 caractères par jeton) : message système + email tronqué. */
function tokensPerEmail(ctx: PassageContext): number {
  const sample = buildDecisionRequest(
    ctx.content,
    prepareEmailInput(
      {
        from: { address: "x@x.fr", name: "" },
        to: [],
        cc: [],
        subject: "",
        date: "",
        text: "",
        html: "",
        attachments: [],
        headers: {},
      },
      ctx.content.input,
    ),
  );
  return (
    Math.ceil((sample.system.length + sample.user.length + (ctx.content.input.bodyMaxChars ?? 2000)) / 4) +
    100
  );
}

/**
 * Rattrapage de l'historique : traite, par lots espacés, les emails arrivés avant l'activation d'une Boîte
 * sur une période choisie. La liste est figée au lancement et la position enregistrée après chaque email.
 */
export class BackfillService {
  constructor(
    private readonly db: Database,
    private readonly passages: PassageService,
    private readonly now: () => number = Date.now,
  ) {}

  private iso(t = this.now()): string {
    return new Date(t).toISOString();
  }

  private row(id: number): Row | null {
    return this.db.query<Row, [number]>("SELECT * FROM backfills WHERE id = ?").get(id);
  }

  get(id: number): BackfillView | null {
    const r = this.row(id);
    return r ? view(r) : null;
  }

  /** Dernier Rattrapage de la Boîte (ou null). */
  latest(mailboxId: number): BackfillView | null {
    const r = this.db
      .query<Row, [number]>("SELECT * FROM backfills WHERE mailbox_id = ? ORDER BY id DESC LIMIT 1")
      .get(mailboxId);
    return r ? view(r) : null;
  }

  /** Emails des Dossiers surveillés reçus depuis `since` et antérieurs au point de départ, du plus récent au plus ancien. */
  private async collect(ctx: PassageContext, since: string): Promise<Item[]> {
    const folders = this.db
      .query<{ folder: string; uid_validity: string; next_uid: number }, [number]>(
        "SELECT folder, uid_validity, next_uid FROM folder_cursors WHERE mailbox_id = ?",
      )
      .all(ctx.mailboxId);
    const items: Item[] = [];
    for (const f of folders) {
      const lock = await ctx.client.getMailboxLock(f.folder);
      try {
        if (openedUidValidity(ctx) !== f.uid_validity) continue;
        // SEARCH SINCE porte sur la date de réception (date interne), fiable sur tous les serveurs.
        const uids =
          (await ctx.client.search({ since: new Date(`${since}T00:00:00Z`) }, { uid: true })) || [];
        for (const uid of uids)
          if (uid < f.next_uid) items.push({ folder: f.folder, uidValidity: f.uid_validity, uid });
      } finally {
        lock.release();
      }
    }
    return items.sort((a, b) => b.uid - a.uid);
  }

  async estimate(mailboxId: number, since: string): Promise<{ ok: true; estimate: BackfillEstimate } | Fail> {
    let estimate: BackfillEstimate | null = null;
    const r = await this.passages.withSession(mailboxId, NO_CONTROL, async (ctx) => {
      const items = await this.collect(ctx, since);
      estimate = {
        count: items.length,
        estimatedTokens: items.length * tokensPerEmail(ctx),
        simulation: this.passages.isSimulation(mailboxId),
      };
    });
    if (!r.ok) return r;
    if (!estimate)
      return { ok: false, status: 502, error: "Estimation impossible : connexion IMAP interrompue." };
    return { ok: true, estimate };
  }

  async create(
    mailboxId: number,
    input: { since: string; batchSize?: number; pauseSeconds?: number },
  ): Promise<{ ok: true; backfill: BackfillView } | Fail> {
    if (this.hasActive(mailboxId))
      return { ok: false, status: 409, error: "Un Rattrapage est déjà en cours pour cette Boîte." };
    let items: Item[] | null = null;
    const r = await this.passages.withSession(mailboxId, NO_CONTROL, async (ctx) => {
      items = await this.collect(ctx, input.since);
    });
    if (!r.ok) return r;
    if (!items)
      return { ok: false, status: 502, error: "Lancement impossible : connexion IMAP interrompue." };
    const list: Item[] = items;
    const created = this.db
      .query<Row, (string | number)[]>(
        `INSERT INTO backfills (mailbox_id, since, status, batch_size, pause_seconds, items, total, created_at, finished_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      )
      .get(
        mailboxId,
        input.since,
        list.length ? "running" : "done",
        input.batchSize ?? 50,
        input.pauseSeconds ?? 30,
        JSON.stringify(list),
        list.length,
        this.iso(),
        list.length ? (null as unknown as string) : this.iso(),
      );
    if (!created) throw new Error("création du Rattrapage impossible");
    return { ok: true, backfill: view(created) };
  }

  private hasActive(mailboxId: number): boolean {
    return Boolean(
      this.db
        .query("SELECT 1 FROM backfills WHERE mailbox_id = ? AND status IN ('running', 'paused')")
        .get(mailboxId),
    );
  }

  private setStatus(id: number, from: Row["status"][], to: Row["status"]): BackfillView | null {
    const r = this.row(id);
    if (!r) return null;
    if (from.includes(r.status)) {
      this.db.run("UPDATE backfills SET status = ?, finished_at = ?, next_batch_at = ? WHERE id = ?", [
        to,
        to === "cancelled" ? this.iso() : null,
        // Reprise : le prochain lot part au tick suivant.
        to === "running" ? null : r.next_batch_at,
        id,
      ]);
    }
    return this.get(id);
  }
  pause(id: number) {
    return this.setStatus(id, ["running"], "paused");
  }
  resume(id: number) {
    return this.setStatus(id, ["paused"], "running");
  }
  cancel(id: number) {
    return this.setStatus(id, ["running", "paused"], "cancelled");
  }

  /** Traite le lot suivant. La position est enregistrée après chaque email : un arrêt ne fait rien perdre. */
  async runBatch(id: number): Promise<void> {
    const b = this.row(id);
    if (b?.status !== "running") return;
    const items = JSON.parse(b.items) as Item[];
    const r = await this.passages.withSession(b.mailbox_id, NO_CONTROL, async (ctx) => {
      let position = b.position;
      const end = Math.min(items.length, position + b.batch_size);
      while (position < end) {
        const folder = items[position]?.folder ?? "";
        const lock = await ctx.client.getMailboxLock(folder).catch(() => null);
        try {
          while (position < end && items[position]?.folder === folder) {
            // Pause ou annulation demandée pendant le lot : on s'arrête entre deux emails.
            if (this.row(id)?.status !== "running") return;
            const item = items[position] as Item;
            const sameFolder = lock && openedUidValidity(ctx) === item.uidValidity;
            const before = { decided: ctx.summary.decided, failed: ctx.summary.failed };
            if (sameFolder) await this.passages.classify(ctx, folder, item.uid, item.uidValidity);
            // Erreur passagère : l'email n'est pas consommé, il sera repris au prochain lot.
            if (ctx.summary.deferred) return;
            position++;
            this.db.run(
              "UPDATE backfills SET position = ?, decided = decided + ?, failed = failed + ? WHERE id = ?",
              [position, ctx.summary.decided - before.decided, ctx.summary.failed - before.failed, id],
            );
          }
        } finally {
          lock?.release();
        }
      }
    });
    const after = this.row(id);
    if (after?.status !== "running") return;
    if (after.position >= after.total) {
      this.db.run(
        "UPDATE backfills SET status = 'done', finished_at = ?, next_batch_at = NULL WHERE id = ?",
        [this.iso(), id],
      );
      return;
    }
    this.db.run("UPDATE backfills SET next_batch_at = ? WHERE id = ?", [
      this.iso(this.now() + after.pause_seconds * 1000),
      id,
    ]);
    if (!r.ok) throw new Error(r.error);
  }
}
