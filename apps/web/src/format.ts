/** Formats d'affichage communs (dates en français, Actions lisibles). */
export const formatDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "—";

export type ActionView = { kind: "move"; folder: string[] } | { kind: "stay"; reason?: string } | null;

export const describeAction = (a: ActionView) =>
  !a ? "—" : a.kind === "move" ? `→ ${a.folder.join("/")}` : "rester en place";

export const STATUS_LABELS: Record<string, string> = {
  simulated: "simulée",
  proposed: "à valider",
  applied: "appliquée",
  kept: "laissée en place",
  moved_by_user: "déplacée à la main",
  failed: "en échec",
  undone: "annulée",
};
