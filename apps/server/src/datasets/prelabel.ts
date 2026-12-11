import { decideEmail } from "../decision/decision-engine";
import type { Logger } from "../logger";
import type { ProfileService } from "../profiles/profile-service";
import type { ProviderService } from "../providers/provider-service";
import type { DatasetService } from "./dataset-service";

export type PrelabelState = {
  running: boolean;
  profileId: number;
  total: number;
  done: number;
  failed: number;
  error: string | null;
};

/**
 * Pré-étiquetage d'un Jeu de données par un Profil, en tâche de fond. Seuls les emails sans étiquette
 * sont soumis ; le résultat est rangé comme suggestion, jamais comme étiquette. L'état est en mémoire :
 * après un redémarrage, relancer reprend là où on en était (les emails déjà suggérés sont sautés).
 */
export class Prelabeler {
  private readonly states = new Map<number, PrelabelState>();
  private readonly tasks = new Map<number, Promise<void>>();

  constructor(
    private readonly datasets: DatasetService,
    private readonly profiles: ProfileService,
    private readonly providers: ProviderService,
    private readonly budgetBlock: (providerIds: number[]) => string | null,
    private readonly logger: Logger,
  ) {}

  state(datasetId: number): PrelabelState | null {
    return this.states.get(datasetId) ?? null;
  }

  /** Attend la fin d'un pré-étiquetage (tests, arrêt). */
  idle(datasetId: number): Promise<void> {
    return this.tasks.get(datasetId) ?? Promise.resolve();
  }

  start(
    datasetId: number,
    profileId: number,
  ): { ok: true; state: PrelabelState } | { ok: false; status: 404 | 409; error: string } {
    if (this.states.get(datasetId)?.running)
      return { ok: false, status: 409, error: "Un pré-étiquetage est déjà en cours." };
    const profile = this.profiles.get(profileId);
    if (!profile) return { ok: false, status: 404, error: "Profil introuvable." };
    const content = profile.version.content;
    const blocked = this.budgetBlock([
      content.providerId,
      ...(content.fallback ? [content.fallback.providerId] : []),
    ]);
    if (blocked) return { ok: false, status: 409, error: blocked };
    const todo = this.datasets
      .emails(datasetId)
      .filter(
        (e) =>
          e.labels === null &&
          !(e.suggestion?.profileId === profile.id && e.suggestion.version === profile.version.number),
      );
    const state: PrelabelState = {
      running: true,
      profileId,
      total: todo.length,
      done: 0,
      failed: 0,
      error: null,
    };
    this.states.set(datasetId, state);
    const run = async () => {
      // Quatre emails à la fois au plus ; le limiteur du Fournisseur garde le dernier mot.
      const queue = [...todo];
      const worker = async () => {
        for (let e = queue.shift(); e; e = queue.shift()) {
          const r = await decideEmail({
            profile: content,
            email: e.email,
            clientFor: (pid) => this.providers.clientFor(pid, { profileId: profile.id }),
          });
          if (r.ok) {
            this.datasets.setSuggestion(e.id, {
              labels: r.retained,
              profileId: profile.id,
              version: profile.version.number,
            });
            state.done++;
          } else {
            state.failed++;
            state.error = r.error;
          }
        }
      };
      await Promise.all(Array.from({ length: 4 }, worker));
      state.running = false;
      this.logger.info("Pré-étiquetage terminé", { datasetId, done: state.done, failed: state.failed });
    };
    this.tasks.set(
      datasetId,
      run().catch((e) => {
        state.running = false;
        state.error = (e as Error).message;
      }),
    );
    return { ok: true, state };
  }
}
