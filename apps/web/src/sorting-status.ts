/** État du tri affiché en bas de la barre latérale : prochain Passage, pause, ou rien d'actif. */
export type SortingStatus = { tone: "ok" | "warn" | "off"; label: string };

type MailboxView = { active: boolean; state: { status: string }; nextRunAt: string | null };

export function sortingStatus(mailboxes: MailboxView[], now: number, timeZone?: string): SortingStatus {
  const active = mailboxes.filter((m) => m.active);
  if (active.length === 0) return { tone: "off", label: "Aucune Boîte active" };
  const paused = active.filter((m) => m.state.status === "paused").length;
  if (paused > 0)
    return { tone: "warn", label: paused === 1 ? "Une Boîte en pause" : `${paused} Boîtes en pause` };
  const next = Math.min(...active.map((m) => (m.nextRunAt ? Date.parse(m.nextRunAt) : Infinity)));
  if (!Number.isFinite(next)) return { tone: "ok", label: "Tri actif" };
  const minutes = Math.ceil((next - now) / 60_000);
  if (minutes <= 1) return { tone: "ok", label: "Prochain passage dans moins d'une minute" };
  if (minutes <= 60) return { tone: "ok", label: `Prochain passage dans ${minutes} min` };
  const time = new Date(next).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone });
  return { tone: "ok", label: `Prochain passage à ${time}` };
}
