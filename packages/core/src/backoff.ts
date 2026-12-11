/** Échecs passagers consécutifs (surcharge, réseau) avant de mettre la Boîte en pause. */
export const MAX_TRANSIENT_FAILURES = 5;
const FIRST_MS = 30_000;
const MAX_MS = 15 * 60_000;

/** Attente avant le prochain essai après le `n`-ième échec passager consécutif ; respecte un Retry-After plus long. */
export function backoffDelayMs(n: number, retryAfterMs?: number | null): number {
  const exponential = Math.min(MAX_MS, FIRST_MS * 2 ** Math.max(0, n - 1));
  return Math.min(MAX_MS, Math.max(exponential, retryAfterMs ?? 0));
}
