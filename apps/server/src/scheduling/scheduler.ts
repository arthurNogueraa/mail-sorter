import type { Database } from "bun:sqlite";
import { nextSlot } from "@mail-sorter/core";
import { Settings } from "../settings";

type JobKind = "scheduled" | "reprise" | "manual" | "backfill";
export type SchedulerStatus = {
  paused: boolean;
  pausedUntil: string | null;
  running: number[];
  queued: number[];
};

type Options = {
  db: Database;
  /** Exécute un Passage complet sur une Boîte (une connexion IMAP). */
  runPassage: (mailboxId: number) => Promise<unknown>;
  /** Traite le prochain lot d'un Rattrapage (même file, même connexion que les Passages). */
  runBackfillBatch?: (backfillId: number) => Promise<unknown>;
  now?: () => number;
  /** Fuseau d'évaluation des expressions cron. */
  timezone?: () => string;
  /** Nombre maximal de Boîtes traitées en parallèle. */
  maxParallel?: number;
  /** Raison pour laquelle une Boîte ne doit pas tourner (budget atteint…) : le créneau est sauté et tracé. */
  blockedReason?: (mailboxId: number) => string | null;
};

const PAUSE_KEY = "scheduler.pause";

/**
 * Planificateur piloté par `tick()` (appelé périodiquement en production, à la main dans les tests) :
 * une file persistée, une seule tâche à la fois par Boîte, au plus `maxParallel` Boîtes en parallèle.
 */
export class Scheduler {
  private readonly db: Database;
  private readonly now: () => number;
  private readonly timezone: () => string;
  private readonly maxParallel: number;
  private readonly settings: Settings;
  private readonly queue: {
    jobId: number;
    mailboxId: number;
    kind: JobKind;
    run: (mailboxId: number) => Promise<unknown>;
  }[] = [];
  private readonly running = new Map<number, Promise<void>>();
  private startup = false;

  constructor(private readonly opts: Options) {
    this.db = opts.db;
    this.now = opts.now ?? Date.now;
    this.timezone = opts.timezone ?? (() => "Europe/Paris");
    this.maxParallel = opts.maxParallel ?? 3;
    this.settings = new Settings(opts.db, this.now);
  }

  private iso(t = this.now()): string {
    return new Date(t).toISOString();
  }

  /** Au démarrage : les tâches restées « en cours » ou « en file » sont interrompues ; le prochain tick fait la reprise. */
  start(): void {
    this.db.run(
      "UPDATE jobs SET status = 'interrupted', finished_at = ? WHERE status IN ('running', 'queued')",
      [this.iso()],
    );
    this.startup = true;
  }

  pause(until: Date | null): void {
    this.settings.set(PAUSE_KEY, { until: until ? until.toISOString() : null });
  }

  resume(): void {
    this.db.run("DELETE FROM settings WHERE key = ?", [PAUSE_KEY]);
  }

  private pausedUntil(): { paused: boolean; until: string | null } {
    const p = this.settings.get<{ until: string | null } | null>(PAUSE_KEY, null);
    if (!p) return { paused: false, until: null };
    if (p.until && Date.parse(p.until) <= this.now()) {
      this.resume();
      return { paused: false, until: null };
    }
    return { paused: true, until: p.until };
  }

  status(): SchedulerStatus {
    const p = this.pausedUntil();
    return {
      paused: p.paused,
      pausedUntil: p.until,
      running: [...this.running.keys()],
      queued: this.queue.map((q) => q.mailboxId),
    };
  }

  /** Un Passage (ou un travail IMAP) est-il en cours ou en file pour cette Boîte ? */
  busy(mailboxId: number): boolean {
    return this.running.has(mailboxId) || this.queue.some((q) => q.mailboxId === mailboxId);
  }

  private insertJob(mailboxId: number, kind: JobKind, status: "queued" | "skipped" | "running"): number {
    const row = this.db
      .query<{ id: number }, [number, string, string, string]>(
        "INSERT INTO jobs (mailbox_id, kind, status, created_at) VALUES (?, ?, ?, ?) RETURNING id",
      )
      .get(mailboxId, kind, status, this.iso());
    return row?.id ?? 0;
  }

  /** Vérifie les créneaux dus et lance ce qui peut l'être. */
  tick(): void {
    const kind: JobKind = this.startup ? "reprise" : "scheduled";
    this.startup = false;
    if (this.pausedUntil().paused) return;
    const now = this.now();
    const boxes = this.db
      .query<{ id: number; schedule: string; last_slot_at: string | null }, [string]>(
        `SELECT id, schedule, last_slot_at FROM mailboxes
         WHERE active = 1 AND profile_id IS NOT NULL AND paused_reason IS NULL
           AND (backoff_until IS NULL OR backoff_until <= ?) ORDER BY id`,
      )
      .all(this.iso(now));
    for (const b of boxes) {
      if (!b.last_slot_at) {
        this.db.run("UPDATE mailboxes SET last_slot_at = ? WHERE id = ?", [this.iso(now), b.id]);
        continue;
      }
      let next: Date | null;
      try {
        next = nextSlot(b.schedule, new Date(b.last_slot_at), this.timezone());
      } catch {
        continue;
      }
      if (!next || next.getTime() > now) continue;
      // Un seul Passage pour tous les créneaux tombés depuis le dernier : jamais de rattrapage créneau par créneau.
      this.db.run("UPDATE mailboxes SET last_slot_at = ? WHERE id = ?", [this.iso(now), b.id]);
      // Un lot de Rattrapage encore en file cède sa place : les Passages planifiés passent en priorité.
      const queuedBatch = this.queue.findIndex((q) => q.mailboxId === b.id && q.kind === "backfill");
      if (queuedBatch !== -1) {
        const [batch] = this.queue.splice(queuedBatch, 1);
        if (batch) {
          this.db.run("UPDATE jobs SET status = 'skipped', finished_at = ?, error = ? WHERE id = ?", [
            this.iso(),
            "Cédé à un Passage planifié.",
            batch.jobId,
          ]);
        }
      }
      if (this.busy(b.id)) {
        this.insertJob(b.id, kind, "skipped");
        continue;
      }
      const blocked = this.opts.blockedReason?.(b.id);
      if (blocked) {
        const jobId = this.insertJob(b.id, kind, "skipped");
        this.db.run("UPDATE jobs SET error = ?, finished_at = ? WHERE id = ?", [blocked, this.iso(), jobId]);
        continue;
      }
      this.queue.push({
        jobId: this.insertJob(b.id, kind, "queued"),
        mailboxId: b.id,
        kind,
        run: this.opts.runPassage,
      });
    }
    this.queueBackfills(now);
    this.pump();
  }

  /** Lots de Rattrapage dus, après les Passages planifiés (une Boîte occupée attend le tick suivant). */
  private queueBackfills(now: number): void {
    const runBatch = this.opts.runBackfillBatch;
    if (!runBatch) return;
    const due = this.db
      .query<{ id: number; mailbox_id: number }, [string, string]>(
        `SELECT b.id, b.mailbox_id FROM backfills b JOIN mailboxes m ON m.id = b.mailbox_id
         WHERE b.status = 'running' AND (b.next_batch_at IS NULL OR b.next_batch_at <= ?)
           AND m.active = 1 AND m.paused_reason IS NULL AND (m.backoff_until IS NULL OR m.backoff_until <= ?)
         ORDER BY b.id`,
      )
      .all(this.iso(now), this.iso(now));
    for (const b of due) {
      if (this.busy(b.mailbox_id) || this.opts.blockedReason?.(b.mailbox_id)) continue;
      this.queue.push({
        jobId: this.insertJob(b.mailbox_id, "backfill", "queued"),
        mailboxId: b.mailbox_id,
        kind: "backfill",
        run: () => runBatch(b.id),
      });
    }
  }

  private pump(): void {
    while (this.running.size < this.maxParallel) {
      const index = this.queue.findIndex((q) => !this.running.has(q.mailboxId));
      if (index === -1) return;
      const [job] = this.queue.splice(index, 1);
      if (!job) return;
      this.execute(job.jobId, job.mailboxId, job.run);
    }
  }

  private execute(jobId: number, mailboxId: number, run = this.opts.runPassage): Promise<unknown> {
    this.db.run("UPDATE jobs SET status = 'running', started_at = ? WHERE id = ?", [this.iso(), jobId]);
    let result: unknown;
    const task = (async () => {
      try {
        result = await run(mailboxId);
        this.db.run("UPDATE jobs SET status = 'done', finished_at = ? WHERE id = ?", [this.iso(), jobId]);
      } catch (e) {
        this.db.run("UPDATE jobs SET status = 'failed', finished_at = ?, error = ? WHERE id = ?", [
          this.iso(),
          (e as Error).message ?? String(e),
          jobId,
        ]);
      } finally {
        this.running.delete(mailboxId);
        this.pump();
      }
    })();
    this.running.set(mailboxId, task);
    return task.then(() => result);
  }

  /**
   * « Trier maintenant » : met un Passage en file pour la Boîte, en respectant la limite de Boîtes en
   * parallèle. Faux si la Boîte a déjà une tâche en cours ou en file.
   */
  enqueue(mailboxId: number): boolean {
    if (this.busy(mailboxId)) return false;
    this.queue.push({
      jobId: this.insertJob(mailboxId, "manual", "queued"),
      mailboxId,
      kind: "manual",
      run: this.opts.runPassage,
    });
    this.pump();
    return true;
  }

  /** Passage demandé à la main : refusé si la Boîte a déjà une tâche en cours ou en file. */
  async runNow(
    mailboxId: number,
    run?: (mailboxId: number) => Promise<unknown>,
  ): Promise<{ ok: true; result: unknown } | { ok: false; error: string }> {
    if (this.busy(mailboxId)) return { ok: false, error: "Un Passage est déjà en cours pour cette Boîte." };
    const jobId = this.insertJob(mailboxId, "manual", "queued");
    return { ok: true, result: await this.execute(jobId, mailboxId, run) };
  }

  /** Attend que toutes les tâches en cours et en file soient terminées. */
  async idle(): Promise<void> {
    while (this.running.size > 0 || this.queue.length > 0) {
      await Promise.all([...this.running.values()]);
      await new Promise((r) => setTimeout(r, 0));
    }
  }
}
