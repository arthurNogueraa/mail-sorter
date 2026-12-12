// Les trois modes de tri d'une Boîte (CONTEXT.md : Mode de tri).
export type SortMode = "simulation" | "review" | "auto";

export const SORT_MODE_LABELS: Record<SortMode, string> = {
  simulation: "Simulation",
  review: "Avec validation",
  auto: "Automatique",
};

/** Ce que fait chaque mode, en une phrase. */
export const SORT_MODE_HELP: Record<SortMode, string> = {
  simulation: "Rien n'est déplacé : vous voyez ce que le tri ferait.",
  review: "Chaque déplacement attend votre accord dans l'Activité.",
  auto: "Les emails sont rangés sans validation. Les emails incertains restent en place, à vérifier.",
};

export const SORT_MODES: SortMode[] = ["simulation", "review", "auto"];

/** Fréquences proposées, en langage clair ; une expression cron reste possible en option avancée. */
export const FREQUENCIES: { cron: string; label: string }[] = [
  { cron: "*/5 * * * *", label: "Toutes les 5 minutes" },
  { cron: "*/15 * * * *", label: "Toutes les 15 minutes" },
  { cron: "*/30 * * * *", label: "Toutes les 30 minutes" },
  { cron: "0 * * * *", label: "Toutes les heures" },
  { cron: "0 */3 * * *", label: "Toutes les 3 heures" },
  { cron: "0 8 * * *", label: "Chaque jour à 8 h" },
  { cron: "0 8,18 * * *", label: "Chaque jour à 8 h et 18 h" },
];

export function frequencyLabel(cron: string): string {
  return FREQUENCIES.find((f) => f.cron === cron.trim())?.label ?? `Personnalisée (${cron})`;
}
