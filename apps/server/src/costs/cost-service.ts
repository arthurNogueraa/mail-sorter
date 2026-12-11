import type { Database } from "bun:sqlite";
import {
  type BudgetState,
  budgetState,
  callCost,
  type ModelPrice,
  monthStart,
  type Usage,
} from "@mail-sorter/core";

/** À qui imputer un appel au modèle (Boîte et Profil), quand on le sait. */
export type Attribution = { mailboxId?: number | null; profileId?: number | null };
export type Budget = { monthly: number | null; spent: number; state: BudgetState };
export type CostLine = { key: string; label: string; cost: number; calls: number };
export type CostReport = {
  from: string;
  to: string;
  total: number;
  /** Appels dont le coût est inconnu (ni coût annoncé ni prix du modèle). */
  unpricedCalls: number;
  byDay: CostLine[];
  byMailbox: CostLine[];
  byProfile: CostLine[];
  byProvider: CostLine[];
};

/** Coûts des appels de décision, prix des modèles et budgets mensuels par Fournisseur. */
export class CostService {
  constructor(
    private readonly db: Database,
    private readonly now: () => number = Date.now,
    private readonly timezone: () => string = () => "Europe/Paris",
  ) {}

  private price(providerId: number, model: string): ModelPrice | null {
    return this.db
      .query<ModelPrice, [number, string]>(
        `SELECT input_per_million AS inputPerMillion, output_per_million AS outputPerMillion
         FROM model_prices WHERE provider_id = ? AND model = ?`,
      )
      .get(providerId, model);
  }

  /** Coût d'un appel (annoncé, sinon d'après la table de prix) ; null si inconnu. */
  costOf(providerId: number, model: string, usage: Usage): number | null {
    return callCost(usage, this.price(providerId, model));
  }

  record(providerId: number, model: string, usage: Usage, who: Attribution = {}): void {
    this.db.run(
      `INSERT INTO model_calls (provider_id, model, mailbox_id, profile_id, input_tokens, output_tokens, cost, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        providerId,
        model,
        who.mailboxId ?? null,
        who.profileId ?? null,
        usage.inputTokens,
        usage.outputTokens,
        callCost(usage, this.price(providerId, model)),
        new Date(this.now()).toISOString(),
      ],
    );
  }

  prices(providerId: number): ({ model: string } & ModelPrice)[] {
    return this.db
      .query<{ model: string } & ModelPrice, [number]>(
        `SELECT model, input_per_million AS inputPerMillion, output_per_million AS outputPerMillion
         FROM model_prices WHERE provider_id = ? ORDER BY model`,
      )
      .all(providerId);
  }

  /** Prix d'un modèle ; null le supprime. S'applique aux appels suivants (le passé n'est pas recalculé). */
  setPrice(providerId: number, model: string, price: ModelPrice | null): void {
    if (!price) {
      this.db.run("DELETE FROM model_prices WHERE provider_id = ? AND model = ?", [providerId, model]);
      return;
    }
    this.db.run(
      `INSERT INTO model_prices (provider_id, model, input_per_million, output_per_million) VALUES (?, ?, ?, ?)
       ON CONFLICT (provider_id, model) DO UPDATE SET input_per_million = excluded.input_per_million,
         output_per_million = excluded.output_per_million`,
      [providerId, model, price.inputPerMillion, price.outputPerMillion],
    );
  }

  /** Début du mois en cours (ISO), dans le fuseau réglé. */
  monthStart(): string {
    return monthStart(new Date(this.now()), this.timezone()).toISOString();
  }

  private spentSince(providerId: number, since: string): number {
    return (
      this.db
        .query<{ s: number | null }, [number, string]>(
          "SELECT SUM(cost) AS s FROM model_calls WHERE provider_id = ? AND created_at >= ?",
        )
        .get(providerId, since)?.s ?? 0
    );
  }

  budget(providerId: number): Budget {
    const monthly =
      this.db
        .query<{ b: number | null }, [number]>("SELECT monthly_budget AS b FROM providers WHERE id = ?")
        .get(providerId)?.b ?? null;
    const spent = this.spentSince(providerId, this.monthStart());
    return { monthly, spent, state: budgetState(spent, monthly) };
  }

  /** Raison de suspension si l'un des Fournisseurs a atteint son budget du mois, sinon null. */
  blockedBy(providerIds: number[]): string | null {
    for (const id of new Set(providerIds)) {
      const b = this.budget(id);
      if (b.state !== "exceeded") continue;
      const name = this.db
        .query<{ name: string }, [number]>("SELECT name FROM providers WHERE id = ?")
        .get(id)?.name;
      return `Budget mensuel de « ${name} » atteint (${b.spent.toFixed(2)} $ / ${b.monthly?.toFixed(2)} $) : Passages suspendus jusqu'au mois prochain ou à une hausse du budget.`;
    }
    return null;
  }

  /** Alertes de budget pour un ensemble de Fournisseurs (tableau de bord). */
  alerts(providerIds: number[]): string[] {
    const out: string[] = [];
    for (const id of new Set(providerIds)) {
      const b = this.budget(id);
      const name = this.db
        .query<{ name: string }, [number]>("SELECT name FROM providers WHERE id = ?")
        .get(id)?.name;
      if (b.state === "exceeded") out.push(`Passages suspendus : budget mensuel de « ${name} » atteint`);
      else if (b.state === "warning" && b.monthly)
        out.push(`Budget de « ${name} » à ${Math.floor((b.spent / b.monthly) * 100)} %`);
    }
    return out;
  }

  monthTotal(): number {
    return (
      this.db
        .query<{ s: number | null }, [string]>("SELECT SUM(cost) AS s FROM model_calls WHERE created_at >= ?")
        .get(this.monthStart())?.s ?? 0
    );
  }

  /** Cumuls sur une période (par défaut le mois en cours). Les jours sont comptés en UTC. */
  report(from = this.monthStart(), to = new Date(this.now() + 1).toISOString()): CostReport {
    const group = (keyExpr: string, labelExpr: string, join = "") =>
      this.db
        .query<CostLine, [string, string]>(
          `SELECT CAST(${keyExpr} AS TEXT) AS key, ${labelExpr} AS label, COALESCE(SUM(c.cost), 0) AS cost,
                  COUNT(*) AS calls
           FROM model_calls c ${join} WHERE c.created_at >= ? AND c.created_at < ?
           GROUP BY ${keyExpr} ORDER BY cost DESC, key`,
        )
        .all(from, to);
    const totals = this.db
      .query<{ total: number | null; unpriced: number }, [string, string]>(
        `SELECT SUM(cost) AS total, SUM(CASE WHEN cost IS NULL THEN 1 ELSE 0 END) AS unpriced
         FROM model_calls WHERE created_at >= ? AND created_at < ?`,
      )
      .get(from, to);
    return {
      from,
      to,
      total: totals?.total ?? 0,
      unpricedCalls: totals?.unpriced ?? 0,
      byDay: group("substr(c.created_at, 1, 10)", "substr(c.created_at, 1, 10)").sort((a, b) =>
        a.key.localeCompare(b.key),
      ),
      byMailbox: group(
        "c.mailbox_id",
        "COALESCE(m.name, 'Hors Boîte')",
        "LEFT JOIN mailboxes m ON m.id = c.mailbox_id",
      ),
      byProfile: group(
        "c.profile_id",
        "COALESCE(p.name, 'Hors Profil')",
        "LEFT JOIN profiles p ON p.id = c.profile_id",
      ),
      byProvider: group("c.provider_id", "pr.name", "JOIN providers pr ON pr.id = c.provider_id"),
    };
  }
}
