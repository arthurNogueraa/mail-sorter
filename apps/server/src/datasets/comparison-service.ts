import type { Database } from "bun:sqlite";
import {
  type Action,
  calibrationTable,
  categoryPath,
  categoryScores,
  computeAction,
  type EmailMessage,
  exactMatch,
  hierarchicalScore,
  majority,
  microMacroF1,
  type ProfileContent,
  pairedBootstrap,
  stability,
  type Verdict,
  verdict,
  wilson,
} from "@mail-sorter/core";
import type { CostService } from "../costs/cost-service";
import { decideEmail } from "../decision/decision-engine";
import type { Logger } from "../logger";
import type { ProfileService } from "../profiles/profile-service";
import type { ProviderService } from "../providers/provider-service";
import type { DatasetService } from "./dataset-service";

type Ref = { profileId: number; version: number };
type Row = {
  id: number;
  dataset_id: number;
  profiles: string;
  passes: number;
  status: "running" | "done" | "failed" | "cancelled" | "interrupted";
  progress_done: number;
  progress_total: number;
  error: string | null;
  created_at: string;
  finished_at: string | null;
};
type Answer = { ok: number; retained: string; scores: string; cost: number | null; latency_ms: number };
type Score = { value: number; low: number; high: number };

export type ProfileResult = {
  profileId: number;
  version: number;
  name: string;
  actionAccuracy: Score;
  exactMatch: Score;
  microF1: number;
  macroF1: number;
  hierarchical: number;
  failed: number;
  passes: number;
  /** Part des emails dont toutes les passes donnent la même Action (null pour une seule passe). */
  stability: number | null;
  /** Somme des coûts connus ; `costComplete` faux si des appels n'ont pas de prix. */
  cost: number;
  costComplete: boolean;
  avgLatencyMs: number;
  categories: {
    id: string;
    name: string;
    precision: number;
    recall: number;
    f1: number;
    support: number;
    absent: boolean;
  }[];
  matrix: { cells: { expected: string; obtained: string; count: number }[] };
};
export type ComparisonView = {
  id: number;
  datasetId: number;
  status: Row["status"];
  progress: { done: number; total: number };
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
  /** Emails étiquetés évalués (même ensemble pour tous les Profils : comparaison appariée). */
  evaluated: number;
  excludedPinned: number;
  passes: number;
  profiles: ProfileResult[];
  verdict: Verdict | null;
  treeWarnings: string[];
};

const actionLabel = (a: Action) => (a.kind === "move" ? a.folder.join("/") : "Reste en place");
const sameAction = (a: Action, b: Action) =>
  a.kind === b.kind &&
  (a.kind === "stay" || (b.kind === "move" && a.folder.join("\u0000") === b.folder.join("\u0000")));
const score = (xs: number[]): Score => {
  const ok = xs.reduce((s, x) => s + x, 0);
  const { low, high } = wilson(ok, xs.length);
  return { value: xs.length ? ok / xs.length : 0, low, high };
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
/** Score moyen par email sur K passes, intervalle par bootstrap (Wilson suppose du 0/1). */
const meanScore = (xs: number[]): Score => {
  const b = pairedBootstrap(xs.length, (idx) => mean(idx.map((i) => xs[i] ?? 0)));
  return { value: mean(xs), low: b.low, high: b.high };
};

/**
 * Comparaison de Versions de Profil sur un Jeu de données : exécution en tâche de fond (file et limites
 * du Fournisseur), réponses en cache par (Version, email, passe), métriques recalculées à chaque lecture
 * pour suivre les corrections d'étiquettes sans rappeler le modèle.
 */
export class ComparisonService {
  private readonly cancelled = new Set<number>();
  private readonly tasks = new Map<number, Promise<void>>();

  constructor(
    private readonly db: Database,
    private readonly datasets: DatasetService,
    private readonly profiles: ProfileService,
    private readonly providers: ProviderService,
    private readonly costs: CostService,
    private readonly logger: Logger,
    private readonly now: () => number = Date.now,
  ) {
    // Après un redémarrage, une Comparaison en cours est marquée interrompue ; la relancer réutilise le cache.
    db.run("UPDATE comparisons SET status = 'interrupted' WHERE status = 'running'");
  }

  private iso() {
    return new Date(this.now()).toISOString();
  }

  private version(ref: Ref): { name: string; content: ProfileContent } | null {
    const p = this.profiles.get(ref.profileId);
    const v = this.profiles.versions(ref.profileId).find((x) => x.number === ref.version);
    return p && v ? { name: p.name, content: v.content } : null;
  }

  /** Emails évalués : étiquetés, et jamais épinglés dans l'une des Versions comparées (appariement conservé). */
  private evaluationSet(datasetId: number, refs: Ref[]) {
    const pinned = new Set<number>();
    for (const r of refs)
      for (const ex of this.version(r)?.content.pinnedExamples ?? [])
        if (ex.sourceId != null) pinned.add(ex.sourceId);
    const labeled = this.datasets.emails(datasetId).filter((e) => e.labels !== null);
    return {
      emails: labeled.filter((e) => !pinned.has(e.id)) as {
        id: number;
        email: EmailMessage;
        labels: string[];
      }[],
      excluded: labeled.filter((e) => pinned.has(e.id)).length,
    };
  }

  private answer(ref: Ref, emailId: number, pass: number): Answer | null {
    return this.db
      .query<Answer, [number, number, number, number]>(
        `SELECT ok, retained, scores, cost, latency_ms FROM comparison_answers
         WHERE profile_id = ? AND version = ? AND dataset_email_id = ? AND pass = ?`,
      )
      .get(ref.profileId, ref.version, emailId, pass);
  }

  start(
    datasetId: number,
    requested: { profileId: number; version?: number }[],
    passes = 1,
  ): { ok: true; comparison: ComparisonView } | { ok: false; status: 400 | 404 | 409; error: string } {
    if (!this.datasets.get(datasetId))
      return { ok: false, status: 404, error: "Jeu de données introuvable." };
    const refs: Ref[] = [];
    for (const r of requested) {
      const p = this.profiles.get(r.profileId);
      if (!p) return { ok: false, status: 400, error: `Profil ${r.profileId} introuvable.` };
      const version = r.version ?? p.version.number;
      if (!this.version({ profileId: p.id, version }))
        return { ok: false, status: 400, error: `Version ${version} de « ${p.name} » introuvable.` };
      refs.push({ profileId: p.id, version });
    }
    if (refs.length === 0) return { ok: false, status: 400, error: "Choisissez au moins un Profil." };
    for (const r of refs) {
      const c = this.version(r)?.content;
      const blocked =
        c && this.costs.blockedBy([c.providerId, ...(c.fallback ? [c.fallback.providerId] : [])]);
      if (blocked) return { ok: false, status: 409, error: blocked };
    }
    const { emails } = this.evaluationSet(datasetId, refs);
    const todo: { ref: Ref; content: ProfileContent; email: (typeof emails)[number]; pass: number }[] = [];
    for (const ref of refs) {
      const content = this.version(ref)?.content as ProfileContent;
      for (const e of emails)
        for (let pass = 1; pass <= passes; pass++)
          if (!this.answer(ref, e.id, pass)) todo.push({ ref, content, email: e, pass });
    }
    const row = this.db
      .query<{ id: number }, [number, string, number, number, string]>(
        `INSERT INTO comparisons (dataset_id, profiles, passes, status, progress_total, created_at)
         VALUES (?, ?, ?, 'running', ?, ?) RETURNING id`,
      )
      .get(datasetId, JSON.stringify(refs), passes, todo.length, this.iso());
    const id = row?.id ?? 0;
    this.tasks.set(id, this.run(id, todo));
    return { ok: true, comparison: this.get(id) as ComparisonView };
  }

  private async run(
    id: number,
    todo: { ref: Ref; content: ProfileContent; email: { id: number; email: EmailMessage }; pass: number }[],
  ) {
    const queue = [...todo];
    let lastError: string | null = null;
    const worker = async () => {
      for (let t = queue.shift(); t && !this.cancelled.has(id); t = queue.shift()) {
        const started = performance.now();
        const r = await decideEmail({
          profile: t.content,
          email: t.email.email,
          clientFor: (pid) => this.providers.clientFor(pid, { profileId: t.ref.profileId }),
        });
        if (!r.ok && r.transient) {
          // Surcharge : la réponse n'est pas mise en cache, elle sera redemandée à la prochaine exécution.
          lastError = r.error;
          continue;
        }
        let cost: number | null = 0;
        for (const a of r.attempts) {
          if (!a.usage || a.providerId === undefined) continue;
          const c = this.costs.costOf(a.providerId, a.model, a.usage);
          cost = cost === null || c === null ? null : cost + c;
        }
        this.db.run(
          `INSERT OR REPLACE INTO comparison_answers (profile_id, version, dataset_email_id, pass, ok, retained, scores, error, cost, latency_ms, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            t.ref.profileId,
            t.ref.version,
            t.email.id,
            t.pass,
            r.ok ? 1 : 0,
            JSON.stringify(r.ok ? r.retained : []),
            JSON.stringify(r.ok ? r.scores : {}),
            r.ok ? null : r.error,
            cost,
            Math.round(performance.now() - started),
            this.iso(),
          ],
        );
        this.db.run("UPDATE comparisons SET progress_done = progress_done + 1 WHERE id = ?", [id]);
      }
    };
    try {
      await Promise.all(Array.from({ length: 4 }, worker));
      const status = this.cancelled.has(id) ? "cancelled" : "done";
      this.db.run("UPDATE comparisons SET status = ?, finished_at = ?, error = ? WHERE id = ?", [
        status,
        this.iso(),
        lastError,
        id,
      ]);
      this.logger.info("Comparaison terminée", { comparisonId: id, status });
    } catch (e) {
      this.db.run("UPDATE comparisons SET status = 'failed', finished_at = ?, error = ? WHERE id = ?", [
        this.iso(),
        (e as Error).message,
        id,
      ]);
    } finally {
      this.cancelled.delete(id);
    }
  }

  /**
   * Seuils calibrés d'une Version comparée : précision et rappel par seuil pour chaque Catégorie, à partir
   * des scores bruts mis en cache (première passe) sur les emails évalués de la Comparaison.
   */
  calibration(id: number, ref: Ref) {
    const row = this.db.query<Row, [number]>("SELECT * FROM comparisons WHERE id = ?").get(id);
    if (!row) return null;
    const refs = JSON.parse(row.profiles) as Ref[];
    if (!refs.some((r) => r.profileId === ref.profileId && r.version === ref.version)) return null;
    const v = this.version(ref);
    if (!v) return null;
    const { emails } = this.evaluationSet(row.dataset_id, refs);
    const answered = emails
      .map((e) => ({ e, a: this.answer(ref, e.id, 1) }))
      .filter((x): x is { e: (typeof emails)[number]; a: Answer } => Boolean(x.a?.ok));
    const scores = answered.map((x) => JSON.parse(x.a.scores) as Record<string, number>);
    const gold = answered.map((x) => x.e.labels);
    return {
      profileId: ref.profileId,
      version: ref.version,
      evaluated: answered.length,
      categories: v.content.categories.map((c) => ({
        id: c.id,
        name: c.name,
        path: categoryPath(v.content.categories, c.id),
        current: c.threshold ?? v.content.threshold,
        ...calibrationTable(scores, gold, c.id),
      })),
    };
  }

  cancel(id: number): ComparisonView | null {
    this.cancelled.add(id);
    return this.get(id);
  }

  idle(id: number): Promise<void> {
    return this.tasks.get(id) ?? Promise.resolve();
  }

  list(datasetId: number): ComparisonView[] {
    return this.db
      .query<{ id: number }, [number]>("SELECT id FROM comparisons WHERE dataset_id = ? ORDER BY id DESC")
      .all(datasetId)
      .map((r) => this.get(r.id))
      .filter((c): c is ComparisonView => c !== null);
  }

  get(id: number): ComparisonView | null {
    const row = this.db.query<Row, [number]>("SELECT * FROM comparisons WHERE id = ?").get(id);
    if (!row) return null;
    const refs = JSON.parse(row.profiles) as Ref[];
    const { emails, excluded } = this.evaluationSet(row.dataset_id, refs);
    const datasetProfile = this.datasets.get(row.dataset_id)?.profile;
    const first = refs[0] ? this.version(refs[0]) : null;
    const reference =
      (datasetProfile ? this.profiles.get(datasetProfile.id)?.version.content : null) ??
      first?.content ??
      null;
    const base = {
      id: row.id,
      datasetId: row.dataset_id,
      status: row.status,
      progress: { done: row.progress_done, total: row.progress_total },
      error: row.error,
      createdAt: row.created_at,
      finishedAt: row.finished_at,
      evaluated: emails.length,
      excludedPinned: excluded,
      passes: row.passes,
    };
    if (!reference || row.status === "running")
      return { ...base, profiles: [], verdict: null, treeWarnings: [] };

    const refIds = reference.categories.map((c) => c.id);
    const parentOf = (id: string) => reference.categories.find((c) => c.id === id)?.parentId ?? null;
    const gold = emails.map((e) => e.labels);
    const expected = emails.map((e) => computeAction(reference, e.labels, e.email, null));
    const nameCount = new Map<number, number>();
    for (const r of refs) nameCount.set(r.profileId, (nameCount.get(r.profileId) ?? 0) + 1);
    const treeWarnings: string[] = [];

    const computed = refs.flatMap((ref): { result: ProfileResult; correct: number[] }[] => {
      const v = this.version(ref);
      if (!v) return [];
      const name = (nameCount.get(ref.profileId) ?? 0) > 1 ? `${v.name} (Version ${ref.version})` : v.name;
      const own = new Set(v.content.categories.map((c) => c.id));
      const missing = reference.categories.filter((c) => !own.has(c.id)).map((c) => c.name);
      if (missing.length) treeWarnings.push(`« ${name} » n'a pas les Catégories : ${missing.join(", ")}.`);
      // K passes : une réponse par passe ; une décision en échec laisse l'email en place.
      const perPass = emails.map((e) =>
        Array.from({ length: row.passes }, (_, k) => this.answer(ref, e.id, k + 1)),
      );
      const answers = perPass.flat();
      const actionsOf = perPass.map((passes, i) =>
        passes.map((a) =>
          a?.ok
            ? computeAction(
                v.content,
                JSON.parse(a.retained) as string[],
                (emails[i] as (typeof emails)[number]).email,
                null,
              )
            : ({ kind: "stay", reason: "uncertain" } as Action),
        ),
      );
      // Catégories retenues par la majorité des passes (une seule passe : la réponse telle quelle).
      const pred = perPass.map((passes) => {
        const count = new Map<string, number>();
        for (const a of passes)
          for (const id of a?.ok ? (JSON.parse(a.retained) as string[]) : [])
            count.set(id, (count.get(id) ?? 0) + 1);
        return [...count.entries()].filter(([, n]) => n * 2 > passes.length).map(([id]) => id);
      });
      const correctPerPass = actionsOf.map((acts, i) =>
        acts.map((a) => (sameAction(expected[i] as Action, a) ? 1 : 0)),
      );
      const emailMeans = correctPerPass.map((xs) => mean(xs));
      // Le verdict (McNemar) demande du 0/1 : vote majoritaire des passes.
      const correct = correctPerPass.map((xs) => majority(xs));
      const obtained = actionsOf.map((acts) => acts[0] as Action);
      const { micro, macro } = microMacroF1(pred, gold, refIds);
      const cells = new Map<string, number>();
      expected.forEach((x, i) => {
        const key = `${actionLabel(x)}\u0000${actionLabel(obtained[i] as Action)}`;
        cells.set(key, (cells.get(key) ?? 0) + 1);
      });
      const costs = answers.map((a) => a?.cost ?? null);
      return [
        {
          correct,
          result: {
            profileId: ref.profileId,
            version: ref.version,
            name,
            actionAccuracy: row.passes > 1 ? meanScore(emailMeans) : score(correct),
            passes: row.passes,
            stability: row.passes > 1 ? stability(actionsOf.map((acts) => acts.map(actionLabel))) : null,
            exactMatch: score(exactMatch(pred, gold)),
            microF1: micro,
            macroF1: macro,
            hierarchical: mean(hierarchicalScore(pred, gold, parentOf)),
            failed: answers.filter((a) => a && !a.ok).length,
            cost: costs.reduce<number>((s, c) => s + (c ?? 0), 0),
            costComplete: costs.every((c) => c !== null),
            avgLatencyMs: Math.round(
              mean(answers.filter((a): a is Answer => a !== null).map((a) => a.latency_ms)),
            ),
            categories: categoryScores(pred, gold, refIds).map((c) => ({
              ...c,
              name: reference.categories.find((x) => x.id === c.id)?.name ?? c.id,
              absent: !own.has(c.id),
            })),
            matrix: {
              cells: [...cells.entries()]
                .map(([k, count]) => {
                  const [exp, obt] = k.split("\u0000");
                  return { expected: exp ?? "", obtained: obt ?? "", count };
                })
                .sort((a, b) => b.count - a.count),
            },
          },
        },
      ];
    });
    return {
      ...base,
      profiles: computed.map((c) => c.result),
      verdict: verdict(computed.map((c) => ({ name: c.result.name, correct: c.correct }))),
      treeWarnings,
    };
  }
}
