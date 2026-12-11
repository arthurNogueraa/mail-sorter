import type { Database } from "bun:sqlite";
import type { Settings } from "./settings";

/**
 * Étapes dans l'ordre de ce que l'utilisateur connaît : son compte email d'abord, puis le modèle de langage,
 * les règles de tri, et enfin l'aperçu sur ses derniers emails avant l'activation en Mode simulation.
 */
export const ONBOARDING_STEPS = [
  { id: "account", label: "Compte" },
  { id: "mailbox", label: "Boîte" },
  { id: "provider", label: "Modèle de langage" },
  { id: "profile", label: "Règles de tri" },
  { id: "activation", label: "Aperçu et activation" },
] as const;
export type StepId = (typeof ONBOARDING_STEPS)[number]["id"];
export type OnboardingView = {
  complete: boolean;
  dismissed: boolean;
  /** Première étape ni faite ni sautée (null si aucune). */
  current: StepId | null;
  steps: { id: StepId; label: string; status: "done" | "skipped" | "todo" }[];
};
type Stored = { skipped: StepId[]; dismissed: boolean };

const KEY = "onboarding";
export const isStep = (s: unknown): s is StepId => ONBOARDING_STEPS.some((x) => x.id === s);

/**
 * Assistant de premier lancement. L'avancement se déduit des données (un Fournisseur existe, etc.) :
 * créer une Boîte ailleurs dans l'UI fait aussi avancer l'assistant. Seuls les choix « sauter » et
 * « fermer » sont mémorisés.
 */
export class Onboarding {
  constructor(
    private readonly db: Database,
    private readonly settings: Settings,
    /** App installée : pas de compte admin, l'étape est faite d'office. */
    private readonly desktop = false,
  ) {}

  private stored(): Stored {
    return this.settings.get<Stored>(KEY, { skipped: [], dismissed: false });
  }

  private has(sql: string): boolean {
    return Boolean(this.db.query(sql).get());
  }

  view(): OnboardingView {
    const { skipped, dismissed } = this.stored();
    const done: Record<StepId, boolean> = {
      account: this.desktop || this.has("SELECT 1 FROM admin"),
      provider: this.has("SELECT 1 FROM providers"),
      mailbox: this.has("SELECT 1 FROM mailboxes"),
      profile: this.has("SELECT 1 FROM profiles"),
      activation: this.has("SELECT 1 FROM mailboxes WHERE active = 1 AND profile_id IS NOT NULL"),
    };
    const steps = ONBOARDING_STEPS.map((s) => ({
      ...s,
      status: done[s.id]
        ? ("done" as const)
        : skipped.includes(s.id)
          ? ("skipped" as const)
          : ("todo" as const),
    }));
    return {
      complete: steps.every((s) => s.status === "done"),
      dismissed,
      current: steps.find((s) => s.status === "todo")?.id ?? null,
      steps,
    };
  }

  private save(next: Partial<Stored>): OnboardingView {
    this.settings.set(KEY, { ...this.stored(), ...next });
    return this.view();
  }

  skip(step: StepId) {
    const { skipped } = this.stored();
    return this.save({ skipped: [...new Set([...skipped, step])] });
  }
  resume(step: StepId) {
    return this.save({ skipped: this.stored().skipped.filter((s) => s !== step) });
  }
  dismiss() {
    return this.save({ dismissed: true });
  }
  restart() {
    return this.save({ dismissed: false, skipped: [] });
  }
}
