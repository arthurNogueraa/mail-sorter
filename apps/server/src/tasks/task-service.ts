// Tâches de fond lancées depuis l'interface (« Trier maintenant », Aperçu, imports du Banc d'essai) : la
// requête répond tout de suite avec la tâche, l'interface suit sa progression et peut l'annuler, et le serveur
// reste disponible pendant ce temps. Les tâches vivent en mémoire : elles ne survivent pas à un redémarrage
// (le travail déjà fait, lui, est enregistré au fil de l'eau).

export type TaskKind = "passage" | "preview" | "import";
export type TaskStatus = "running" | "done" | "failed" | "cancelled";

/** Ce que reçoit le travail : signaler sa progression, savoir s'il doit s'arrêter, laisser respirer le serveur. */
export type TaskControl = {
  progress(done: number, total: number | null): void;
  readonly signal: AbortSignal;
  /** Rend la main à la boucle du serveur (à appeler dans les boucles longues). */
  breathe(): Promise<void>;
};

export type TaskOutcome = { ok: true; result: unknown } | { ok: false; status: number; error: string };

export type TaskView = {
  id: string;
  kind: TaskKind;
  label: string;
  mailboxId: number | null;
  status: TaskStatus;
  progress: { done: number; total: number | null };
  /** Code HTTP équivalent du résultat (200 si réussi), pour que l'interface le traite comme une réponse. */
  httpStatus: number | null;
  result: unknown;
  error: string | null;
  startedAt: string;
  endedAt: string | null;
};

/** Une tâche terminée reste consultable ce temps-là, puis disparaît. */
const KEEP_FINISHED_MS = 15 * 60_000;

/** Contrôle sans effet, pour appeler les mêmes services hors tâche (CLI, Planification, tests). */
export const NO_CONTROL: TaskControl = {
  progress: () => {},
  signal: new AbortController().signal,
  breathe: () => Promise.resolve(),
};

export const breathe = () => new Promise<void>((r) => setImmediate(r));

export class TaskService {
  private tasks = new Map<string, TaskView & { abort: AbortController }>();
  private seq = 0;

  constructor(private readonly now: () => number = Date.now) {}

  start(
    o: { kind: TaskKind; label: string; mailboxId?: number | null },
    work: (control: TaskControl) => Promise<TaskOutcome>,
  ): TaskView {
    this.purge();
    const abort = new AbortController();
    const task = {
      id: `t${++this.seq}-${this.now().toString(36)}`,
      kind: o.kind,
      label: o.label,
      mailboxId: o.mailboxId ?? null,
      status: "running" as TaskStatus,
      progress: { done: 0, total: null as number | null },
      httpStatus: null as number | null,
      result: null as unknown,
      error: null as string | null,
      startedAt: new Date(this.now()).toISOString(),
      endedAt: null as string | null,
      abort,
    };
    this.tasks.set(task.id, task);
    const control: TaskControl = {
      progress: (done, total) => {
        task.progress = { done, total };
      },
      signal: abort.signal,
      breathe,
    };
    // Lancé au tour suivant : la requête qui démarre la tâche répond d'abord.
    void breathe()
      .then(() => work(control))
      .then(
        (out) => {
          task.httpStatus = out.ok ? 200 : out.status;
          if (out.ok) task.result = out.result;
          else task.error = out.error;
          task.status = abort.signal.aborted ? "cancelled" : out.ok ? "done" : "failed";
        },
        (e: unknown) => {
          task.httpStatus = 500;
          task.error = e instanceof Error ? e.message : String(e);
          task.status = "failed";
        },
      )
      .finally(() => {
        task.endedAt = new Date(this.now()).toISOString();
      });
    return this.view(task);
  }

  get(id: string): TaskView | null {
    const t = this.tasks.get(id);
    return t ? this.view(t) : null;
  }

  /** Tâches en cours et terminées récemment, les plus récentes d'abord. */
  list(): TaskView[] {
    this.purge();
    return [...this.tasks.values()].reverse().map((t) => this.view(t));
  }

  /** Demande l'arrêt : le travail s'interrompt au prochain point de contrôle, ce qui est fait reste fait. */
  cancel(id: string): TaskView | null {
    const t = this.tasks.get(id);
    if (!t) return null;
    if (t.status === "running") t.abort.abort();
    return this.view(t);
  }

  /** Tâche en cours pour cette Boîte et ce type, s'il y en a une. */
  running(kind: TaskKind, mailboxId: number): TaskView | null {
    for (const t of this.tasks.values())
      if (t.status === "running" && t.kind === kind && t.mailboxId === mailboxId) return this.view(t);
    return null;
  }

  private view(t: TaskView & { abort: AbortController }): TaskView {
    const { abort: _abort, ...v } = t;
    return { ...v, progress: { ...v.progress } };
  }

  private purge() {
    const limit = this.now() - KEEP_FINISHED_MS;
    for (const [id, t] of this.tasks) if (t.endedAt && Date.parse(t.endedAt) < limit) this.tasks.delete(id);
  }
}
