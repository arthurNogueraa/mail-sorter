import { nextSlot } from "./schedule";

/** Consommation d'un appel au modèle ; `reportedCost` : coût annoncé par le Fournisseur (OpenRouter), en dollars. */
export type Usage = { inputTokens: number; outputTokens: number; reportedCost?: number | null };
/** Prix d'un modèle, en dollars par million de jetons. */
export type ModelPrice = { inputPerMillion: number; outputPerMillion: number };
export type BudgetState = "ok" | "warning" | "exceeded";

/** Coût d'un appel : celui annoncé par le Fournisseur, sinon jetons × prix ; null si inconnu. */
export function callCost(usage: Usage, price: ModelPrice | null): number | null {
  if (typeof usage.reportedCost === "number" && Number.isFinite(usage.reportedCost))
    return usage.reportedCost;
  if (!price) return null;
  return (
    (usage.inputTokens * price.inputPerMillion + usage.outputTokens * price.outputPerMillion) / 1_000_000
  );
}

/** Alerte à 80 % du budget mensuel, suspension à 100 %. */
export function budgetState(spent: number, budget: number | null): BudgetState {
  if (budget === null) return "ok";
  if (spent >= budget) return "exceeded";
  return spent >= budget * 0.8 ? "warning" : "ok";
}

/** Premier jour du mois en cours à minuit, dans le fuseau donné. */
export function monthStart(now: Date, timezone: string): Date {
  // Le dernier « 1er du mois à minuit » passé : on part de 32 jours avant et on avance tant qu'on reste dans le passé.
  let start = nextSlot("0 0 1 * *", new Date(now.getTime() - 32 * 86_400_000), timezone) ?? now;
  for (;;) {
    const next = nextSlot("0 0 1 * *", start, timezone);
    if (!next || next.getTime() > now.getTime()) return start;
    start = next;
  }
}
