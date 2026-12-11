import type { Database } from "bun:sqlite";
import { Settings } from "../settings";

export const DEFAULT_RETENTION_DAYS = 90;

/**
 * Maintenance périodique (appelée avec le tick du planificateur) : purge du journal au-delà de la
 * rétention réglée. Le registre « déjà traité » n'est jamais purgé : un email n'est jamais retraité.
 */
export function runMaintenance(db: Database, now: () => number = Date.now): { purgedDecisions: number } {
  const days = new Settings(db, now).get("journal.retentionDays", DEFAULT_RETENTION_DAYS);
  const limit = new Date(now() - days * 86_400_000).toISOString();
  // Les coûts (sans donnée personnelle) sont gardés 400 jours pour comparer d'une année sur l'autre.
  db.run("DELETE FROM model_calls WHERE created_at < ?", [new Date(now() - 400 * 86_400_000).toISOString()]);
  return { purgedDecisions: db.run("DELETE FROM decisions WHERE created_at < ?", [limit]).changes };
}
