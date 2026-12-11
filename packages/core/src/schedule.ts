import { Cron } from "croner";

/** null si l'expression cron est valide, sinon un message lisible. */
export function validateCron(expr: string): string | null {
  try {
    new Cron(expr, { paused: true });
    return null;
  } catch (e) {
    return `Expression de Planification invalide (${(e as Error).message}). Exemple : */15 * * * * (toutes les 15 min).`;
  }
}

/** Prochain créneau strictement après `after`, dans le fuseau `timezone`. */
export function nextSlot(expr: string, after: Date, timezone: string): Date | null {
  return new Cron(expr, { paused: true, timezone }).nextRun(after);
}

/** Vrai si au moins un créneau est tombé entre le dernier Passage (exclu) et maintenant (inclus). */
export function missedSlot(expr: string, lastRun: Date | null, now: Date, timezone: string): boolean {
  if (!lastRun) return false;
  const next = nextSlot(expr, lastRun, timezone);
  return next !== null && next.getTime() <= now.getTime();
}

export type PauseOption = "1h" | "tomorrow" | "indefinite";

/** Fin d'une Pause globale ; null = indéfinie. « tomorrow » = le lendemain (calendaire, heure locale) à 7 h. */
export function pauseUntil(option: PauseOption, now: Date, timezone: string): Date | null {
  if (option === "indefinite") return null;
  if (option === "1h") return new Date(now.getTime() + 3600_000);
  const midnight = nextSlot("0 0 * * *", now, timezone);
  if (!midnight) return null;
  return nextSlot("0 7 * * *", new Date(midnight.getTime() - 1000), timezone);
}
